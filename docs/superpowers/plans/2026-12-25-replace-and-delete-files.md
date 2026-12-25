# Editing Page: Replacing and Deleting Files, Implementation Plan

**Goal:** A new version of a file takes the place of the old one under the same name, an unused file can be deleted, and undo is gone.

**Architecture:** Replacing and deleting are two new operations of the draft. Publishing archives the old files, copies the new ones as S3 multipart uploads that are not completed (so nobody sees them), commits the pages, then completes each upload with `If-Match`, deletes, and clears CloudFront. The stored state remembers that a publication is online, and from there it only goes forward. The function's publication records give way to the list of publications in the stored conversation.

**Tech Stack:** Node, plain JavaScript, Hono, S3, CloudFront, React, Vite, Vitest with Testing Library, `node --test`, Oxlint, plain CSS, Bash, Terraform.

**Spec:** docs/superpowers/specs/2026-12-25-replace-and-delete-files-design.md
**Built:** yes

## Checks

- `make check-editor-function`
- `make check-editor`
- `make check-website`
- `make check-functions`
- `make check-infra`
- `terraform -chdir=packages/infrastructure fmt -check -recursive`

## Global Constraints

- The only new dependency is `@aws-sdk/client-cloudfront`, pinned to `3.1194.0` like the other SDK packages. Use yarn.
- Plain JavaScript, ES modules, arrow functions, Oxlint. `lib/draft`, `lib/panel` and `lib/assistant` end statements with semicolons; the rest of the function and the page do not. Code and comments in English; comments say why and never mention a specification, a plan or one of its numbers. Text the user reads is in French.
- The look is the existing one (`DESIGN.md`): no new colour, control or icon.
- Sizes are written with a narrow no-break space (`\u202f`) before the unit, by the existing `formatSize` of `lib/panel/changes.mjs`.
- Never copy a function, tests included: move it to one shared place.
- Call the person "the user" in code, tests and documents, and use "they". No e-mail address in any committed file.
- Do not edit `README.md`, `AGENTS.md`, `docs/editing-page-owner-guide.md` or `docs/guide-modifier-mon-site.md` in any task (see Documentation).
- Do not deploy, do not run `terraform apply` or `plan`, and do not run `yarn evals`: it calls the paid model.
- One commit per task, Conventional Commits.

## Review Focus

1. The prepared copy of a replacement is gone when it is needed, because S3 refused it or dropped it: it is made again from the private copy, and the publication still finishes (Task 6).
2. A file of the site whose name today's cleaning would change, `MPs&Globalisation.xls`: it is recognized, replaced under its exact name, and its cached copies are cleared however the link writes the `&` (Tasks 3 and 4).
3. The user first has the new file linked under its free name, then says it should replace the old one: refused until the link is taken back, so that no page links to a name that will not exist (Task 4).
4. A new request is made while a publication is unfinished: finishing does not lose the new changes, which are shown afterwards (Task 6).
5. The page is opened while a replacement of several gigabytes is still to be copied: it opens within seconds and shows what is left, instead of waiting for the copy (Task 6).

## Documentation

`README.md`, `AGENTS.md` and the two guides they point to are updated once, after the last task. They must then say: no undo anywhere; replacing and deleting; the archive (`archives/<date-time>/<name>` in the private bucket, 365 days); how the owner puts an archived file back by hand: find it, copy it to `data/<name>` of the site's bucket, clear `/data/<name>` on the site's distribution; `make frontend-upload FILE=<name>`; and that `make frontend-deploy` no longer sends `data/`. `DESIGN.md` belongs to Task 8.

## Contracts

Used by several tasks. Names and shapes are fixed here.

**Attachment** (stored): `{ id, given, name, type, size, photoSize, uploadId, status }`. `given` is the name the user's computer sent; `name` is the free name the file gets if it goes on the site as a new file. One stored earlier has no `given`: read `given ?? name`.

**Operations:** `{ action: 'replace_file', args: { name, fileId } }` and `{ action: 'delete_file', args: { name } }`, where `name` is the exact name on the site.

**Draft** (`currentDraft()`), added to `place`:

```js
replace: [{ name, fileId, variant, size, contentType, ready, current: { etag, size } }],
remove: [{ name, etag, size }],
```

**`state.publishing`**, the publication being made:

```js
{
  id, parent, files, count, pageCount, after, summary,
  place, replace, remove,     // as in the draft
  progress: {},               // saved copies, by `place/<name>`, `prepare/<name>` or `archive/<name>`
  archived: {},               // name -> { etag, key }: which version is in the archive
  online: null,               // { sha, at } once the pages are published; sha is null without a commit
  swapped: [], cleared: [],   // names already replaced or deleted; names whose cached copies are cleared
}
```

**`state.publications`**: `[{ id, count, pageCount, at, after, sha }]`, oldest first. An entry made earlier may carry `kind` and lack `sha`.

**State view:** `publications: [{ id, count, pageCount, at, after }]`; `panel.kind` is `'draft' | 'unfinished' | 'published'`; `panel.pageCount` leaves out "Fichiers"; `panel.publication` is `{ id, at }` when published.

**A change of kind `file`** in `panel.pages`: `{ id, kind, label, segments, photo, facts?, picture? }`. `facts` is a list of French sentences, shown in order. `photo`, for a replaced picture, is `{ name, before: { url, label: 'Image actuelle', file }, after: { url, label: 'Nouvelle image', file } }`.

---

### Task 1: The function without undo

**UI items:** none
**Depends on:** none

**Files:**
- Delete: `packages/functions/editor/lib/publish/undo.mjs`, `test/publish/undo.test.mjs`
- Modify: `packages/functions/editor/lib/publish/{publish,shared,view,discard,draft}.mjs`, `lib/panel/changes.mjs`, `lib/http/routes.mjs`, `lib/store/{state,sweep}.mjs`, `lib/files/uploads.mjs`, `lib/assistant/{tools,loop}.mjs`, `instructions.md`, `index.mjs`, `evals/{requests,run}.mjs`
- Test: the tests of those modules, `test/fakes/uploads.mjs`

**Interfaces:**
- Produces: `publisher` with `currentDraft, workingCopy, lastPublication, publicationsSince, publish, discard, view` only; `lastPublication()` gives the last entry of `state.publications` or null; `publicationsSince(id)` reads the same list; `uploads.deleteCopies(id)` deletes the two private objects of a file and leaves the attachment list alone; `versionOf({ files, place })`; `BUSY` is the single label `'Mise en ligne en cours…'`.

- [ ] **Step 1: Write the failing tests**

```js
// trace.test.mjs
test('a publication leaves one entry, after the message it follows', ...)
  // view().publications deepEqual [{ id, count: 1, pageCount: 1, at: '2026-12-21T10:00:00.000Z', after: 'm2' }]
  // (await t.publisher.lastPublication()).sha === the sha of the commit
test('a conversation stored earlier opens with its traces', ...)
  // entry { id: 'p0', kind: 'publish', count: 1, pageCount: 1, at, after: 'm2' }, showPublished: true:
  // panel.kind === 'published', panel.publication deepEqual { id: 'p0', at }
test('publishing writes no publication record', ...)
  // no key of t.bucket.objects starts with 'publication'
// publish.test.mjs
test('the private copies of published files are deleted once the publication is done', ...)
  // t.uploads.copies.size === 0; a failure of deleteCopies still gives result 'done'
// state.test.mjs
test('an unfinished publication or an undo to confirm of the earlier version is dropped', ...)
  // stored { undoPreview: true, publishFailed: true, publishing: { id, kind: 'undo', place: [], takeOff: [] } }
  // read(): publishing === null, publishFailed === false, 'undoPreview' in state === false
// sweep.test.mjs
test('what the earlier version kept for undo is deleted', ...)
  // publication.json and publications/p1.json are gone, however recent; files/f2 named only by p1 and 91 days old is gone
// routes.test.mjs
test('there is no route to undo', ...) // POST /api/undo, POST and DELETE /api/undo/preview: 404
// uploads.test.mjs
test('a name that was used earlier and is free can be used again', ...) // start({ name: 'paper.pdf' }) gives 'paper.pdf'
```

In `loop.test.mjs` the list of offered actions has no `show_undo`, and two publications since the last message are both told, then `They are on the site now.` Delete the tests that only describe undo, restore, former names or publication records. Tests that crash the function by failing the write of `publications/…` fail the `store.update` that follows the commit instead.

- [ ] **Step 2: Run** `yarn --cwd packages/functions/editor test`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement**
  - Remove `undo`, `previewUndo`, `cancelUndo`, `show_undo`, `undoPreview`, `takeOff` of plans and intents, `kind` of publications, `namesOnceOnSite`, `cannot`, `nameTaken`, `DRAFT_FIRST`, `PUBLICATION_KEY`, `publicationKey`, `removedFiles` and `photoUrls.before` of `describeChanges`, and `formerNames` of `makeUploads`. `summaryOf({ titles })` loses its other two sentences.
  - `finish` adds the entry with its `sha` in the same write that empties the draft, then deletes the private copies of the published files; a failure there is ignored, since the daily clean-up deletes them later.
  - `state.mjs`: on load, drop `undoPreview`, and drop `publishing` (with `publishFailed`) when it has a `takeOff` list, which only the earlier version wrote.
  - `sweep`: every key under the prefix `publication` is deleted, and no record protects a file any more.
  - `instructions.md`: remove what it says about `show_undo`; the tests of `instructions.test.mjs` that quote it go too. Remove the trial request about undoing and `undoPreview` of the trials.

- [ ] **Step 4: Run** `make check-editor-function`. Expected: PASS. `grep -rniE "undo|restore" packages/functions/editor/{lib,evals,index.mjs,instructions.md}` only finds the code that drops the earlier version's leftovers.

- [ ] **Step 5: Commit** `feat(editor)!: remove undo from the function`

### Task 2: The page without undo

**UI items:** UI-10, UI-12
**Depends on:** none

**Files:**
- Modify: `packages/editor/src/{words,flow,useEditor}.js`, `src/api/client.js`, `src/components/{Block,Trace}.jsx`, `src/dev/DevApp.jsx`, `src/dev/states/block.js`
- Test: `packages/editor/src/{words,flow}.test.js`, `src/useEditor.test.jsx`, `src/api/client.test.js`, `src/components/{Block,Conversation}.test.jsx`

**Interfaces:**
- Produces: `actions` with `publish` and `discard`, and no `undo`, `previewUndo` or `cancelUndo`; `words.js` exports `amount`, `PUBLISHED = 'Publié'` and `CONFIRM = { draft }` in place of `RESULT` and the other kinds; `flow.js` no longer exports `isUndoing`.

- [ ] **Step 1: Write the failing tests** (they prove UI-10 and UI-12)

```js
// Block.test.jsx, with a published panel, also when publication still carries { kind, canUndo: true }
test('UI-10: the result says how much, and offers only to see the site', ...)
  // heading 'Publié', text '6 changements sur 2 pages. Le site est à jour.' with deployment 'updated'
  // link 'Voir le site'; queryAllByRole('button') has length 0; no text /annuler|rétablir/i
test('UI-12: the note speaks of the earlier version', ...)
  // "Si l'ancienne version apparaît encore, attendez un peu et actualisez la page."
// Conversation.test.jsx: every trace starts with 'Publié · '
// flow.test.js: a panel that changes from null to 'draft' neither goes to the end nor takes the focus
```

- [ ] **Step 2: Run** `yarn --cwd packages/editor test`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** Delete the tests, development states (`annulation`, `annulation-echec`, `annule`, `retablissement`, `retabli`) and branches that only serve undo and restore. A problem with the result has no button to stand next to, so `Block` no longer shows one there.

- [ ] **Step 4: Run** `make check-editor`. Expected: PASS. `grep -rniE "undo|rétabl" packages/editor/src` finds only the test about settings, "does not undo it".

- [ ] **Step 5: Commit** `feat(editor)!: remove undo from the page`

### Task 3: Archiving, preparing, swapping and clearing the cache

**UI items:** none
**Depends on:** none

**Files:**
- Create: `packages/functions/editor/lib/files/copy.mjs`, `lib/files/cache.mjs`
- Modify: `packages/functions/editor/lib/files/site.mjs`, `package.json`, `yarn.lock`, `test/fakes/s3-client.mjs`, `test/fakes/site-files.mjs`
- Create: `packages/functions/editor/test/fakes/cache.mjs`
- Test: `packages/functions/editor/test/files/site.test.mjs`, `test/files/cache.test.mjs` (new)

**Interfaces:**
- Produces, on `makeSiteFiles(...)`, next to `list`, `place` and `abandon`, which keep their behaviour:

```js
prepare({ fileId, variant, name, contentType, size, progress, save, deadline })
  // -> { done: false } | { done: true, prepared: { uploadId, parts, expected } }; nothing is visible yet
swap({ name, prepared, current })          // current: ETag on the site, or null when there is no file
  // -> 'done' | 'changed' (another version is there) | 'gone' (the prepared copy no longer exists)
archive({ name, etag, size, progress, save, deadline })
  // -> { done: false } | { done: true, key }; throws { code: 'changed' } when the site has another version
abandonArchive({ key, uploadId })
takeOff({ name, etag })                    // -> 'done' (deleted or already absent) | 'changed'
```

  `makeCache({ client, distributionId })` gives `clear(names): Promise<void>`. `copy.mjs` exports `copyParts({ client, source, target, contentType, size, progress, save, deadline, now })`, the multipart copy that `place`, `prepare` and `archive` share, with `source: { bucket, key, etag? }` and `target: { bucket, key }`; it gives `{ done, uploadId, parts, expected }`.
- The fakes: `makeFakeSiteFiles` answers the same methods, with `archived: [{ name, etag }]` and `swapped: [name]` to look at; `makeFakeCache()` gives `{ cleared: [names], clear }`.

- [ ] **Step 1: Write the failing tests**

```js
// site.test.mjs; the site holds data/paper.pdf with ETag 'old'
test('a prepared replacement is not visible until it is swapped', ...)
  // after prepare: site/data/paper.pdf still has etag 'old'; after swap({ current: 'old' }): 'done', etag === prepared.expected
  // the completion was sent with IfMatch '"old"' and without IfNoneMatch
test('swapping twice is the same as once', ...)                    // second swap: 'done', one object
test('a file that changed is not swapped', ...)                    // site etag 'newer': 'changed', still 'newer'
test('a file that disappeared is reported as changed, and swapped with current null', ...) // IfNoneMatch '*'
test('a prepared copy that no longer exists is reported as gone', ...)
test('a conflict while the version is still the same gives gone, and drops the upload', ...) // 409 ConditionalRequestConflict
test('a 6 GB file is archived in parts, under its name and the date', ...)
  // key 'archives/2026-12-21T10-00-00-000Z/paper.pdf' in the private bucket, size 6 GiB, content type 'application/pdf'
  // every UploadPartCopy carries CopySourceIfMatch '"old"'
test('a 6 GB replacement is prepared in parts and swapped in one step', ...) // 12 parts, one completion
test('two versions of one file are two archived files', ...)
test('archiving a version that is no longer there says changed', ...)
test('a long archive goes on where it stopped, under the same key', ...) // deadline, then progress: one CreateMultipartUpload
test('a saved copy that S3 has dropped is started again', ...)      // progress.uploadId unknown: a new upload, done: true
test('takeOff says whether the file is gone', ...)                 // 'done', 'done' when absent, 'changed' for another ETag
// cache.test.mjs
test('clears each file under every way its address is written', ...)
  // clear(['paper.pdf', 'MPs&Globalisation.xls']): Paths.Items deepEqual
  // ['/data/paper.pdf', '/data/MPs&Globalisation.xls', '/data/MPs%26Globalisation.xls'], Quantity 3
test('clearing the same files again is a new request', ...)        // two different CallerReference values
test('nothing to clear sends nothing', ...)
```

- [ ] **Step 2: Run** `node --test packages/functions/editor/test/files/*.test.mjs`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement**
  - Move the part copying of `place` to `copyParts`; `expected` is saved before returning, as today. When a saved upload is unknown to S3 (`NoSuchUpload`), it starts once more without the saved progress.
  - Archive key: the ISO date and time with `:` and `.` turned into `-`, then the name. The key is part of the saved progress. The content type comes from `typeOf(name)`, else `application/octet-stream`, because a multipart copy does not keep it.
  - CloudFront wants reserved characters such as `&` left as they are, but browsers ask for a link as the page writes it: clear both `encodeURI(name)`, with `#` and `?` also encoded, and `encodeURIComponent(name)`, once when they are equal.
  - The fake S3 learns `IfMatch` on completion (412, or 404 `NoSuchKey` without a file) and `CopySourceIfMatch` (412).

- [ ] **Step 4: Run** `make check-editor-function`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(editor): archive, prepare and swap files of the site`

### Task 4: Replacing and deleting in the draft

**UI items:** UI-2
**Depends on:** Task 1

**Files:**
- Create: `packages/functions/editor/lib/draft/uses.mjs`, `lib/draft/attached.mjs`
- Modify: `packages/functions/editor/lib/draft/{operations,replay,links}.mjs`, `lib/files/{names,uploads}.mjs`, `lib/publish/{shared,draft,view}.mjs`, `lib/assistant/tools.mjs` (`context`), `lib/http/routes.mjs`, `lib/panel/labels.mjs`
- Test: `packages/functions/editor/test/draft/{uses,attached,files}.test.mjs` (new), `test/files/{names,uploads}.test.mjs`, `test/http/routes.test.mjs`, `test/publish/publish.test.mjs`

**Interfaces:**
- Produces:

```js
sameName(a, b)            // names.mjs: equal after cleanName, without regard to capitals
pageName(id, title)       // labels.mjs: pageTitle without its leading 'Page ' before a capital or «: 'Publications', "Page d'accueil"
dataNamesIn(source, path) // uses.mjs, moved from shared.mjs
usesOf(content)           // uses.mjs: Map path -> source gives Map file name -> [{ id, name }], one item per page
                          // whatever the languages; id 'shared' for shared texts; home first, shared last, others by id
fileStatesOf(operations)  // operations.mjs: { replaced: Map(site name -> fileId), deleted: Set(site name) }
portraitName(files)       // operations.mjs: name under /data/ of the home page photo, or null
takePlace({ attachments, operations }, { fileId, earlierId }) // attached.mjs: the same two, changed
```

  `context.attachments` maps an id to `{ name, given, photoSize }` everywhere it is made. `fileView` of `view.mjs` is exported and gives `name: given ?? name`.

- [ ] **Step 1: Write the failing tests**

```js
// names.test.mjs
assert.ok(sameName('Résumé final.PDF', 'resume-final.pdf')); assert.ok(sameName('MPs&Globalisation.xls', 'MPs-Globalisation.xls'))
// uses.test.mjs, on the real content
usesOf(content).get('GDA_Poster.pdf')  // [{ id: 'ateliers', name: 'Ateliers' }]
usesOf(content).get('Int_Axes.pdf')    // [{ id: 'livres', name: 'Livres' }, { id: 'logiciels', name: 'Logiciels et données' }]
usesOf(content).has('unused.pdf')      // false; a file linked from identity.json has id 'shared'
// files.test.mjs: apply() with site ['GDA_Poster.pdf', 'MPs&Globalisation.xls', 'unused.pdf', 'photoweb.jpg']
test('a replacement changes no page and keeps the exact name of the site', ...)
  // given 'gda_poster.PDF', name 'gda_poster-2.PDF': accepted, files.size === 0
test('a file replaces only a file of the same name', ...)                    // code 'other-name'
test('a file already linked under its own name cannot replace another', ...) // code 'file-linked'
test('a file is replaced once, by one file', ...)                            // code 'already-replaced'
test('a file that a page links to cannot be deleted, and the pages are named', ...)
  // code 'file-in-use', details.pages deepEqual ['Ateliers'], also when only the draft links to it
test('a file whose last link the draft removes can be deleted, and the removal can no longer be taken back alone', ...)
  // withdraw of the first operation: code 'needed-by'
test('a link to a file marked for deletion is refused', ...)                 // code 'file-deleted'
test('replacing a file marked for deletion is refused, and the reverse', ...) // 'file-deleted', 'already-replaced'
test('a replaced home photo needs its reduced copy', ...)                    // photoweb.jpg, photoSize null: 'no-reduced-photo'
test('set_photo with a file that replaces another uses the name of the site', ...)
  // portrait.src ends with '/data/<site name>'; when it is already there, src does not change
// attached.test.mjs
test('a new version of a file that is not published yet takes its place', ...)
  // earlier { id: 'f1', given: 'a.pdf', name: 'a.pdf' }, new { id: 'f2', given: 'a.pdf', name: 'a-2.pdf' }
  // attachments: only f2, with name 'a.pdf'; operations naming f1 (set_photo, replace_file) now name f2; links untouched
test('it is refused for another name, an unknown file, or a file the draft already uses', ...)
  // 'other-name', 'unknown-file', 'file-linked'
// uploads.test.mjs: start({ name: 'C:\\x\\Mon article.pdf' }) stores given 'Mon article.pdf', name 'Mon-article.pdf'
// routes.test.mjs, proves UI-2
test('UI-2: a file keeps the name of the user\'s computer, before and after sending', ...)
  // attachment { given: 'paper.pdf', name: 'paper-2.pdf' }: attachments[0].name and messages[0].files[0].name are 'paper.pdf'
```

- [ ] **Step 2: Run** `yarn --cwd packages/functions/editor test`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement**
  - `replay.mjs` gives each operation the states (`replaced`, `deleted`) of the operations applied before it. `checkLink` refuses a deleted file with its own code and says to take the deletion back first; a file that replaces another cannot be linked under its own `name`.
  - `replace_file` and `delete_file` return no updated page. A name that is not on the site gives `unknown-file`. Every message says what to do next, since the model reads it.
  - The name of an attached file is the replaced name when `replaced` holds its id, else its `name`; `set_photo` and `filesNamedBy` use it.
  - `given` is the last part of the path, at most 255 characters, normalized to NFC, because macOS sends accents as separate characters.
  - `routes.mjs` stores the files of a message with `fileView`.

- [ ] **Step 4: Run** `make check-editor-function`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(editor): replace and delete files in the draft`

### Task 5: Describing replaced and deleted files

**UI items:** UI-4, UI-5, UI-6, UI-7, UI-9
**Depends on:** Task 1, Task 4

**Files:**
- Modify: `packages/functions/editor/lib/panel/changes.mjs`, `lib/publish/{draft,shared,view,publish}.mjs`
- Test: `packages/functions/editor/test/panel/changes.test.mjs`, `test/publish/draft.test.mjs` (new)

**Interfaces:**
- Consumes: `usesOf`, `fileStatesOf`, `portraitName` (Task 4).
- Produces: `replace` and `remove` of the draft (Contracts); `versionOf({ files, place, replace, remove })`; `describeChanges` also takes `replacedFiles: [{ name, size, current: { size }, pages: [name], pictures?: { before, after } }]`, `deletedFiles: [{ name, size }]` and `unfinished = false`, and returns `{ count, pageCount, pages }`.

- [ ] **Step 1: Write the failing tests.** They prove what the function says for the items above; Task 7 proves that the page shows it.

```js
// changes.test.mjs
// UI-4, UI-5: replacedFiles [{ name: 'paper.pdf', size: 1_300_000, current: { size: 1_100_000 }, pages: ['Publications'] }]
//   label 'Fichier remplacé', segments [{ op: 'ins', text: 'paper.pdf (PDF, 1,3\u202fMo)' }], facts deepEqual
['Remplace la version en ligne (PDF, 1,1\u202fMo).', "Page qui l'utilise : Publications.", 'Une fois publié, ce remplacement ne peut pas être annulé.']
//   two pages: "Pages qui l'utilisent : Livres, Logiciels et données."; none: "Il n'est utilisé sur aucune page."
// UI-6: with pictures, photo deepEqual { name: 'nuage.png', before: { url, label: 'Image actuelle', file: 'nuage.png (Image, 380\u202fKo)' },
//   after: { url, label: 'Nouvelle image', file: 'nuage.png (Image, 420\u202fKo)' } }
// UI-7: deletedFiles [{ name: 'paper.pdf', size: 1_100_000 }]: label 'Fichier supprimé', segments [{ op: 'del', text: 'paper.pdf (PDF, 1,1\u202fMo)' }],
//   facts ["Il n'est plus utilisé sur aucune page.", 'Une fois publiée, cette suppression ne peut pas être annulée.']
// UI-9: two changes on home and one file: count 3, pageCount 1; one replaced file only: count 1, pageCount 0
// unfinished: true leaves only the first fact of each
// draft.test.mjs, with setup({ site }) and operations added to the state
test('a replacement alone is a change to publish', ...)            // changes.count === 1, files.size === 0, replace deepEqual the contract
test('a replaced file is described with the pages of the draft', ...) // a link added by the draft counts
test('another version of the file on the site changes the version of the draft', ...) // new ETag: other version; same for a file to delete
test('a replaced picture is shown from the site and from the private copy, whatever its size', ...)
  // before 'https://site.example/data/nuage.png', after 'https://private/files/f1/original?signed', also above 10 MB
test('a replaced home photo is the reduced one', ...)              // variant 'photo.jpg', contentType 'image/jpeg', size photoSize
test('a file that is linked again on main is no longer deleted, and the user is told', ...)
  // remove deepEqual [], and the message lists the summary of the operation
```

- [ ] **Step 2: Run** `yarn --cwd packages/functions/editor test`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** `current` comes from the listing of the site at that moment, so a file that changed gives another version. A file that replaces another is never in `place`. The variant is `photo.jpg` for a `set_photo` of that file, or when `portraitName` of the content with the draft applied is the replaced name. The address of a file on the site is `siteOrigin` + `/data/` + `encodeURIComponent(name)`. `planOf` and `view` take `pageCount` from `changes`. Until Task 6, `publish` refuses a draft with a replacement or a deletion, with `PublishFailed`.

- [ ] **Step 4: Run** `make check-editor-function`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(editor): describe replaced and deleted files`

### Task 6: Publishing in the safe order

**UI items:** UI-11, UI-13, UI-14
**Depends on:** Task 1, Task 3, Task 4, Task 5

**Files:**
- Create: `packages/functions/editor/lib/publish/forward.mjs`
- Modify: `packages/functions/editor/lib/publish/{publish,view,discard,shared}.mjs`, `lib/store/{state,sweep}.mjs`, `lib/assistant/loop.mjs` (briefing), `index.mjs` (`makeCache` with `new CloudFrontClient({})` and `SITE_DISTRIBUTION_ID`), `test/helpers/publisher.mjs`
- Test: `packages/functions/editor/test/publish/files.test.mjs` (new), `test/publish/{publish,trace}.test.mjs`, `test/store/sweep.test.mjs`, `test/assistant/loop.test.mjs`

**Interfaces:**
- Consumes: Task 3's site files and cache, Task 5's draft.
- Produces: `makePublisher({ ..., cache })`; `makeForward({ store, siteFiles, cache, uploads })` with `run({ onEvent, deadline }): Promise<'done' | 'continue'>` and `leftOf(publishing): { replace, remove }`; `state.publishing` as in Contracts; panel kind `'unfinished'`. `setup()` of the test helper also returns `cache`, and `attach` takes `given`.

- [ ] **Step 1: Write the failing tests** in `files.test.mjs`. `calls` records the order of the calls to the fakes.

```js
test('the order is archive, new files, prepared copies, commit, swap, delete, cache', ...)
  // deepEqual ['archive a.pdf', 'archive old.pdf', 'place new.pdf', 'prepare a.pdf', 'commit', 'swap a.pdf', 'takeOff old.pdf', 'clear a.pdf,old.pdf']
test('UI-11: a publication of files only makes no commit, and is recorded like any other', ...)
  // octokit.commits.length unchanged; entry { count: 1, pageCount: 0 }, lastPublication().sha === null, panel.kind 'published'
test('an attached file without an answer is neither published nor lost', ...)
  // given 'paper.pdf' is on the site and no operation names the attached file: other changes are published,
  // paper.pdf keeps its ETag, nothing is placed, and the attachment is still there
test('a replacement and a change of a page are published together', ...) // one commit, one entry { count: 2, pageCount: 1 }
test('a new file can take the name of one deleted earlier', ...)
test.each: 'a failure of <archive | place | prepare | commit> leaves the site as it was', ...
  // rejects with code 'publish'; the site files are deepEqual to before; panel.kind 'draft', panel.error 'failed' (UI-13)
test('a file replaced on the site during the preparation stops the publication', ...)
  // result 'stale', notice 'updated', no commit, new files taken off, prepared copies abandoned
test('a file linked again on main during the preparation is not deleted', ...) // result 'stale'
test('UI-14: a failure after the pages leaves only what is left to do', ...)
  // a.pdf swaps, b.pdf fails: rejects 'publish'; panel { kind: 'unfinished', count: 1, pageCount: 0, error: 'failed' },
  // its only change is b.pdf with one fact; operations are [] and view().publications is []
test('a cache that cannot be cleared leaves the publication unfinished', ...) // the swapped files are still listed
test('opening the page finishes an interrupted publication, once', ...)
  // crash after the commit, after a swap, and before the last write: view() gives 'published', one entry, one commit
test('an unfinished publication is finished before anything else is published', ...)
  // publish({ version: 'other' }) gives 'done', and the new operations are still in the draft, then shown as kind 'draft'
test('discard of an unfinished publication that cannot be finished is refused', ...) // nothing is emptied
test('a file that changed after the pages were published is archived too, then replaced', ...)
  // siteFiles.archived deepEqual [{ name: 'a.pdf', etag: 'old' }, { name: 'a.pdf', etag: 'newer' }]
test('a prepared copy that is gone is prepared again', ...)        // first swap 'gone': two prepares, then 'done'
test('opening the page does not wait for a long copy', ...)
  // a prepare that answers { done: false }: view() gives kind 'unfinished'; the deadline it got is 10 s from now
test('finishing a long copy answers continue, then done', ...)
test('a retry does not archive the same version twice', ...)
// sweep.test.mjs
test('the archive is never cleaned, and an unfinished publication keeps its files', ...)
  // archives/2026-01-01T00-00-00-000Z/a.pdf stays after 400 days and after discard; files/f1 of publishing.replace stays
// loop.test.mjs
test('the model is told that a publication is unfinished', ...)    // briefing contains 'The last publication is not finished'
```

- [ ] **Step 2: Run** `node --test packages/functions/editor/test/publish/files.test.mjs`. Expected: FAIL.

- [ ] **Step 3: Implement**
  - Before the pages, in `publish.mjs`: verify the private copies of `place` and `replace`, archive `replace` and `remove`, `place`, `prepare`. A retry keeps saved copies and archived versions that still apply and abandons the rest. Any failure takes the new files off again, except when it is unknown whether the commit was made, as today.
  - Just before the commit, the draft is made again from the current `main` and the current listing. Another version is `stale`: new files are taken off, prepared copies abandoned, `publishing` emptied. The commit is made on the head that was just checked. Without a changed page there is no commit.
  - One write then sets `online`, empties `operations` and `placed`, and removes the published attachments. For a publication without pages, this write is the moment it is published.
  - `forward.mjs` tries every file, so that one failure does not hold back the others: compare the site with `prepared.expected`, archive a version that is not archived yet, prepare when there is no copy, swap or take off; at most 3 rounds per file for `changed` or `gone`. Then it clears the cache for what is in place, and fails if anything is left. When all is cleared, one write adds the entry, sets `showPublished` and empties `publishing`, and the private copies are deleted. New operations are not touched.
  - `recover` also finds the commit of an interrupted publication, as today, and sets `online` first. `view` calls it with a deadline of 10 s. The panel is `unfinished` while `online` is set, before any draft, with `error: 'failed'` unless work is going on. `discard` fails unless `recover` ends with nothing left.
  - The briefing says that new changes are shown once the user has clicked "Terminer".

- [ ] **Step 4: Run** `make check-editor-function`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(editor): publish replaced and deleted files`

### Task 7: Replaced, deleted and unfinished in the page

**UI items:** UI-1, UI-2, UI-4, UI-5, UI-6, UI-7, UI-8, UI-9, UI-10, UI-11, UI-12, UI-13, UI-14
**Depends on:** Task 2

**Files:**
- Modify: `packages/editor/src/words.js`, `src/components/{Block,ChangeList}.jsx`, `src/styles/block.css`
- Create: `packages/editor/src/dev/states/files.js`
- Test: `packages/editor/src/words.test.js`, `src/flow.test.js`, `src/components/{Block,ChangeList,FileCard}.test.jsx`, `src/dev/states/states.test.js`

**Interfaces:**
- Consumes: the state view of Contracts (not the function itself).
- Produces: `CONFIRM.unfinished`; development states `fichier-question`, `fichier-remplace`, `image-remplacee`, `fichier-autre-nom`, `fichier-supprime`, `fichier-echec`, `fichier-publie`, `a-terminer`, `a-terminer-plusieurs`.

- [ ] **Step 1: Write the failing tests**

```js
// words.test.js, UI-9
[{ count: 3, pageCount: 1 }, '3 changements sur 1 page'], [{ count: 1, pageCount: 0 }, '1 changement']
// ChangeList.test.jsx
test('UI-4, UI-5, UI-7: the facts of a file are shown under it, in order', ...)
  // the label, the text in <ins> or <del>, then one <p class="fact"> per fact
test('UI-6: a replaced picture shows both pictures, named by the file, with its text and facts', ...)
  // images 'Image actuelle, nuage.png' and 'Nouvelle image, nuage.png'; the segment text and facts are there too
// Block.test.jsx
test('UI-11: a publication of files only is up to date at once', ...)
  // pageCount 0, deployment null: '1 changement. Le site est à jour.'
test('UI-13: a failure before anything is online', ...)
  // "Rien n'a changé sur le site, et vos changements sont conservés." and the button 'Réessayer'
test('UI-14: what is left to do has one button', ...)
  // panel { kind: 'unfinished', count: 1, pageCount: 0, error: 'failed' }: heading 'Ce qui reste à faire', '1 changement. Le reste est déjà en ligne.',
  // heading "La publication n'est pas terminée", "Le reste est en ligne, mais ce fichier n'a pas encore été mis à jour."
  // buttons deepEqual ['Terminer'], enabled; a click calls actions.publish once; count 2: "mais ces fichiers n'ont pas encore été mis à jour."
  // while working: 'Publication en cours…', and no heading of failure
// FileCard.test.jsx, UI-2: the name is shown as given, with accents and spaces, with and without `sent`
// flow.test.js: 'unfinished' stands where a draft does, and its failure takes the focus
// states.test.js: the nine ids are there; `fichier-question` and `fichier-autre-nom` hold the assistant's
// sentences of UI-3 and UI-8, and the latter lists 'Nouveau fichier' article-2.pdf with '3 changements sur 1 page'
```

- [ ] **Step 2: Run** `yarn --cwd packages/editor test`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** After the sentence of UI-14 comes "Réessayez dans un instant. Si cela se reproduit, contactez le responsable du site.", as in the mock, which also gives the order inside a replaced picture: text, pictures, facts. A fact is `400 16px/1.5` in the interface font, in the muted colour, without margin. The sample data of the states is that of the mock; sentences of the function are copied exactly from Task 5.

- [ ] **Step 4: Run** `make check-editor`. Expected: PASS. UI-1, and the look of every state on a wide and a narrow screen, must be judged by Impeccable's reviewer against the mock.

- [ ] **Step 5: Commit** `feat(editor): show replaced, deleted and unfinished files`

### Task 8: The design document

**UI items:** UI-1
**Depends on:** Task 2, Task 7

**Files:**
- Modify: `DESIGN.md`

- [ ] **Step 1: Run** `grep -niE "annul|undo|rétabl|restor" DESIGN.md` and note what is about undoing a publication ("Annuler" in "Réglages" stays).
- [ ] **Step 2: Correct it.** The red button is "Publier", "Réessayer" or "Terminer"; the tick stands before "Publié" only; the plain buttons and the result lose undo; "Undo to confirm" gives way to "Unfinished publication". Add the facts under a file and the two pictures of a replaced one, with the values of `block.css`.
- [ ] **Step 3: Run** the same search. Expected: only "Réglages" is left. That the document describes the page as it is must be judged by the reviewer.
- [ ] **Step 4: Commit** `docs(design): describe replaced files and unfinished publications`

### Task 9: The assistant asks, replaces and deletes

**UI items:** UI-3, UI-8
**Depends on:** Task 1, Task 4, Task 5, Task 6

**Files:**
- Modify: `packages/functions/editor/lib/assistant/{tools,loop}.mjs`, `instructions.md`, `evals/{requests,run}.mjs`
- Test: `packages/functions/editor/test/assistant/{tools,loop,instructions}.test.mjs`, `test/evals.test.mjs`

**Interfaces:**
- Consumes: `usesOf`, `sameName`, `fileStatesOf`, `takePlace` (Task 4), `uploads.deleteCopies` (Task 1).
- Produces: the actions `replace_file({ fileId, name })`, `delete_file({ name })` and `replace_attached_file({ fileId, earlierId })`; `makeAssistant` takes `uploads`; a trial request may give `site: [{ name, size }]` and files with `given`.

- [ ] **Step 1: Write the failing tests**

```js
// loop.test.mjs: what the model reads for each attached file
'- f1: "paper.pdf" (PDF, 1200 bytes, ready). On the site there is paper.pdf (1100 bytes), used by: Publications. As a new file its name would be paper-2.pdf.'
//   used by nothing: 'used by no page'; name free: 'Its name is free: it would be paper.pdf.'; already replacing: 'It replaces paper.pdf in the draft.'
//   same name as an earlier attached file: 'The file f0, attached earlier and not published, has the same name.'
test('a file name with a line break stays on one line of the briefing', ...)
test('a file attached earlier gives way only once the answer is stored', ...)
  // after the reply: attachments without f1, f2 named 'a.pdf', deleteCopies called with 'f1'; when the model fails: nothing changed
// tools.test.mjs
test('a change that removes the last link to a file of the site says so', ...)
  // result.unused deepEqual ['GDA_Poster.pdf']; absent while one language still links to it, and for a file nobody linked to before
test('deleting a used file is refused with the names of its pages', ...)
test('list_files says which pages use each file', ...)              // { name, type, size, usedBy: ['Ateliers'] }
// summaries: 'Fichier remplacé : paper.pdf', 'Fichier supprimé : paper.pdf'
// instructions.test.mjs: the three actions are described; matches /Voulez-vous le remplacer par celui-ci/, /contraire/, /pendant un an/
```

  In `evals.test.mjs`, a right and a wrong draft for each trial request of Step 3.

- [ ] **Step 2: Run** `yarn --cwd packages/functions/editor test`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement**
  - `instructions.md` explains, with one French example each:
    - Same name as a file of the site: ask first and name the pages, "Un fichier paper.pdf est déjà sur le site, à la page Publications. Voulez-vous le remplacer par celui-ci ?" Do not ask when the message already says so. Prepare nothing with the file before the answer. Several files: one question that names them all, and the user may choose some.
    - Yes: `replace_file`, and no link to change; the home photo too, with `set_photo` only for another description or when the photo of the page is another file. No: say the name it will have, "Pour garder les deux, le nouveau fichier s'appellera paper-2.pdf sur le site.", and link to that name.
    - Same name as a file attached earlier and not published: the same question, then `replace_attached_file`; it cannot be taken back. When the name is on the site too, one question is enough.
    - Another name for a new version: link to the new name everywhere, in all languages, and change the visible text of a link when it is the old name.
    - `unused` in a result: ask once whether to delete those files, in one question. After a no, never ask again about them in the conversation. On request, delete any file that no page uses. To link to a file marked for deletion, take the deletion back first.
    - Undo: propose to prepare the opposite change ("le changement contraire"). A replaced or deleted file has to be attached again, or the owner can put it back "pendant un an". Never offer to contact the owner.
  - Trial requests, on `GDA_Poster.pdf` (page `ateliers`) and `CIGDA_Comb-v1.1.R` (page `livres/cigda`): a new version with the same name, then "Oui"; "Remplace l'ancien GDA_Poster.pdf par celui-ci." without any question; a different document with the same name, linked from `recherches` as `GDA_Poster-2.pdf`, which the answer names (UI-8); `CIGDA_Comb-v1.2.R` in place of `v1.1`, then "Oui" to deleting; "annule la dernière publication", answered by a question or by the opposite change.

- [ ] **Step 4: Run** `make check-editor-function`. Expected: PASS. UI-3 and UI-8 depend on the real model: a person judges them, with the trial requests after the build.

- [ ] **Step 5: Commit** `feat(editor): let the assistant replace and delete files`

### Task 10: Permissions, cache and archive rule

**UI items:** none
**Depends on:** none

**Files:**
- Modify: `packages/infrastructure/editor.tf`, `packages/infrastructure/cloudfront.tf`, `packages/infrastructure/outputs.tf`

**Interfaces:**
- Produces: the environment variable `SITE_DISTRIBUTION_ID` of the function; the output `editor_private_bucket_name`.

- [ ] **Step 1: Change `editor.tf`**
  - `SiteBucketData` gains `s3:GetObject`, still on `data/*` only: S3 requires it to replace or delete a given version.
  - A statement `ClearSiteCache`: `cloudfront:CreateInvalidation` on `aws_cloudfront_distribution.site.arn`. Leave the `description` of the policy as it is: changing it would replace the policy.
  - `SITE_DISTRIBUTION_ID = aws_cloudfront_distribution.site.id`.
  - A second rule in `aws_s3_bucket_lifecycle_configuration.editor`: id `delete-old-archives`, prefix `archives/`, expiration after 365 days.
- [ ] **Step 2: Change `cloudfront.tf`.** A policy `aws_cloudfront_response_headers_policy.site_data` with the custom header `Cache-Control: no-cache`, `override = true`: browsers ask again and get "not modified" for an unchanged file, while CloudFront goes on keeping its copies, because the policy only acts on what viewers receive. An `ordered_cache_behavior` for `/data/*` on the site distribution, equal to the default one, function association included, plus that policy.
- [ ] **Step 3: Add the output** `editor_private_bucket_name` (`aws_s3_bucket.editor.id`), described as the bucket that also holds the archive.
- [ ] **Step 4: Run** `make check-infra` and `terraform -chdir=packages/infrastructure fmt -check -recursive`. Expected: `Success! The configuration is valid.`, and no file listed. The reviewer checks that no permission is wider than above.
- [ ] **Step 5: Commit** `feat(infra): let the editor replace files, and archive them for a year`

### Task 11: Deploying pages only, and sending one file

**UI items:** none
**Depends on:** Task 10

**Files:**
- Create: `packages/website/scripts/upload-file.sh`, `scripts/upload-file.test.mjs`, `scripts/run-with-stubs.mjs`
- Modify: `packages/website/scripts/deploy.sh`, `scripts/deploy.test.mjs`, `scripts/pull-public.sh` (comments only), `package.json` (`upload`, `test:scripts`), `Makefile`

**Interfaces:**
- Consumes: the outputs `bucket_name`, `cloudfront_distribution_id` and `editor_private_bucket_name` (Task 10).
- Produces: `make frontend-upload FILE=<name>`; `runWithStubs(script, { args, input, answers }): { calls, status, stdout, stderr }`, moved out of `deploy.test.mjs` and used by both tests, where `answers` gives the output and exit code of a stubbed command by its start.

- [ ] **Step 1: Write the failing tests**

```js
// deploy.test.mjs, in place of 'the sync of data/ never deletes published files'
test('nothing is sent to data/', ...) // no call matches /^aws s3 (sync|cp) dist\/data/; the sync of dist/ still excludes data/*
// upload-file.test.mjs; the local file is made in a temporary folder given by PUBLIC_DATA_DIR
test('a new file is sent and its cached copies are cleared', ...)      // no question; cp to s3://<bucket>/data/new.pdf, one invalidation
test('replacing asks first; no sends nothing', ...)                    // input 'n\n': status 0, no cp, no invalidation
test('replacing archives the old file, then sends the new one', ...)   // input 'o\n': the first cp goes from s3://<bucket>/data/a.pdf
  // to s3://<private>/archives/<date-time>/a.pdf, matching /archives\/\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ\/a\.pdf$/
test('a failed archive sends nothing', ...)                            // status !== 0, no cp to data/
test('a site that cannot be read is an error, not a new file', ...)    // head-object fails with (403): status !== 0, no cp
test('a missing name, a path or a file that is not there is refused', ...) // '', 'x/a.pdf', 'none.pdf'
test('a name with & is cleared under both ways of writing it', ...)    // /data/M&G.xls and /data/M%26G.xls
```

- [ ] **Step 2: Run** `yarn --cwd packages/website test:scripts`. Expected: FAIL.

- [ ] **Step 3: Implement.** `head-object` tells whether the file is on the site: only its `(404)` means it is not. The question shows the size and date of the current file, and only `o` or `oui` says yes. Bash of macOS (3.2). `make frontend-upload` passes the name quoted, through `yarn --cwd packages/website upload "$(FILE)"`. In `deploy.sh`, remove the pass over `data/`, correct the comment on the two passes, and keep `--exclude "data/*"`. In `pull-public.sh`, only the comments that name `yarn deploy` as the way to send files change.

- [ ] **Step 4: Run** `make check-website`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(website): send one file at a time and keep data/ out of the deployment`

---

## After deployment, by hand

The function and the infrastructure go together (`make backend-deploy`), then the page (`make editor-deploy`).

1. The trial requests against the real model: `yarn --cwd packages/functions/editor evals` with `MODEL_ID` set. It is paid.
2. Open a PDF of the site, replace it through the assistant, publish, and open the same address again in the same browser: the new version is shown.
3. Delete a file that no page uses: its address answers "not found", and its copy is in the archive.
4. Put that file back as the owner's guide says.
