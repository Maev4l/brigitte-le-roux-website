# Editing Page: Changes Inside the Conversation, Implementation Plan

**Goal:** One wide conversation in which the changes, their buttons and the trace of each publication follow the assistant's answer, with picture previews, a setting for the Enter key and the public site's icon.

**Architecture:** The function keeps a separate list of publications in the stored conversation and serves it with the state; the page combines messages and publications into one ordered flow with a pure function, and renders the block of changes inside it. The setting of the Enter key is one small JSON file per account in the private bucket, with its own route. No new dependency and no change of infrastructure.

**Tech Stack:** Node 24, plain JavaScript, Hono, S3, React 18, Vite 8, Vitest with Testing Library, `node --test`, Oxlint, plain CSS.

**Spec:** docs/superpowers/specs/2026-12-22-editor-inline-changes-design.md
**Built:** yes

## Checks

- `make check-editor`
- `make check-editor-function`

## Global Constraints

- No new dependency, no change under `packages/infrastructure/`, no change of the public website.
- Plain JavaScript, ES modules, arrow functions, Oxlint. Code and comments in English; comments say why and never mention a specification or a plan. Text the user reads is in French.
- The look is the existing one: the variables of `packages/editor/src/styles/theme.css`, Fraunces and Bricolage Grotesque, flat, 6 px corners. Text is at least 16 px and controls at least 48 px high.
- The page's security headers forbid inline styles, inline scripts and `data:` pictures. Pictures may come from the page itself, `blob:`, the public site and the private bucket.
- Column of at most 1120 px of content with 32 px on each side (20 px below 900 px); running text stops at 75ch.
- One scroll area in the conversation. Nothing is `sticky` or `fixed`, and the list of changes is never folded or shortened.
- Where the mock (`docs/superpowers/specs/2026-12-22-editor-inline-changes-design-screens.html`) and the spec differ, the spec wins. The dark bar of the mock is not part of the page.
- Call the person "the user" in code, tests and documents, and use "they". No e-mail address in any committed file.
- Do not edit `README.md`, `AGENTS.md`, `DESIGN.md`, `PRODUCT.md` or `docs/editing-page-owner-guide.md` in any task.
- Do not deploy, and do not run `yarn evals`: it calls the paid model.
- One commit per task, Conventional Commits.

## Review Focus

1. An answer that takes the last change out of the draft: the block disappears and the earlier "Publié" is shown in full again, without moving the focus or the scroll of someone who had scrolled up (Task 6).
2. The message box area grows, because a file is attached or the window is made smaller, while the end of the conversation is in view: the block's buttons stay in view (Task 7).
3. Restoring a publication that had a new home page photo: the photo is no longer on the site, so it is shown from its private copy and not as a broken picture (Task 2).
4. The Enter key held down, or pressed to end an accented or composed character in Safari, with the setting "envoie le message": one message at most, never a cut word (Task 11).
5. Two accounts used one after the other in the same tab: the second never gets the setting of the first (Task 11).

## Contracts

Used by several tasks. Names and shapes are fixed here.

**Kinds of publication:** `'publish'`, `'undo'`, `'restore'`. A `restore` is the undo of an undo; undoing a `restore` is an `undo`. Records made before this change only hold `'publish'` and `'undo'` and are read as they are.

**State view** (`GET /api/state` and the last event of every stream), changes only:

```js
{
  publications: [{ id, kind, count, pageCount, at, after }], // oldest first; `after` is a message id or null
  panel: {
    kind,       // 'draft' | 'undo' | 'restore' | 'published'
    pageCount,  // number, or null when the publication was recorded without it
    publication // for 'published': { id, at, kind, canUndo }, `kind` as above
    // count, pages, error, notice: unchanged
  },
}
```

**Changes in `panel.pages`:** a change of kind `file` may carry `picture: { url }`; a change of kind `photo` carries `photo: { before: { url, label, file }, after: { url, label, file } }`, where `file` is the text shown when the picture cannot be loaded.

**Settings:** `GET /api/settings` answers `{ enter }`; `POST /api/settings` with `{ enter }` saves and answers `{ enter }`. `enter` is `'newline'` (default) or `'send'`.

---

### Task 1: Trace of publications in the function

**UI items:** none
**Depends on:** none

**Files:**
- Modify: `packages/functions/editor/lib/store/state.mjs` (`emptyState`)
- Modify: `packages/functions/editor/lib/publish/publish.mjs` (`planOf`, `finish`, `attempt`)
- Modify: `packages/functions/editor/lib/publish/undo.mjs`, `lib/publish/shared.mjs`, `lib/publish/view.mjs`
- Modify: `packages/functions/editor/lib/assistant/loop.mjs` (`publicationNote`, `publicationNotes`)
- Test: `packages/functions/editor/test/publish/trace.test.mjs` (new), `test/publish/undo.test.mjs`, `test/publish/publish.test.mjs`, `test/http/routes.test.mjs`, `test/assistant/loop.test.mjs`

**Interfaces:**
- Produces: `publications` and `panel.pageCount` of the state view; panel kind `'restore'`; `undoPlan.plan()` returns `kind: 'undo' | 'restore'`; the publication record and the intent gain `pageCount`, and the intent gains `after`.

- [ ] **Step 1: Write the failing tests** in `trace.test.mjs`, on `setup()` of `test/helpers/publisher.mjs`. Seed messages with `t.store.update`.

```js
test('a publication leaves one entry, after the message it follows', async () => {
  // messages: m1 (user), m2 (assistant); one operation on the home page
  const { publications, panel } = await t.publisher.view()
  assert.deepEqual(publications, [{ id: panel.publication.id, kind: 'publish', count: 1, pageCount: 1, at: '2026-12-21T10:00:00.000Z', after: 'm2' }])
  assert.equal(panel.pageCount, 1)
})
test('publish, undo, undo again: three entries of kinds publish, undo, restore', ...)
  // assert.deepEqual(publications.map(({ kind }) => kind), ['publish', 'undo', 'restore'])
test('undoing a restored publication is an undo', ...) // fourth entry has kind 'undo'
test('an interrupted publication finished later leaves one entry, at the message it followed when it was asked', ...)
  // interrupt after the commit as 'view finishes an interrupted publication that reached main' does,
  // add message m3 to the state, call view() twice: one entry, with after === 'm2'
test('without any message the entry has after null', ...)
test('a stored conversation without the list opens, and gets it with its next publication', ...)
  // store.update deletes `publications`; view().publications is []; after publishing its length is 1
test('a record without a number of pages gives pageCount null', ...)
  // rewrite publication.json without pageCount; view().panel.pageCount === null
test('starting the conversation again empties the list', ...) // discard(), then view().publications is []
```

In `undo.test.mjs`:

```js
test('the preview of an undone publication is of kind restore', ...)
  // after one undo: (await t.publisher.previewUndo()).panel.kind === 'restore'
  // after the restore: the record has kind 'restore' and the commit message matches /^content: rétablissement de la dernière publication/
test('a refused restore says rétablie, a refused undo says annulée', ...)
  // copies cleared, after an undo: /^Cette publication ne peut plus être rétablie : la copie du fichier « rapport\.pdf » n'est plus conservée\.$/
  // page changed after a publication: /^Cette publication ne peut plus être annulée : /
```

In `routes.test.mjs`: `'a message left without an answer can be retried after a publication'`: a failed user message, then a publication, then `POST /api/messages/retry` answers 200 and its last event is `state`, with the assistant's answer as last message. In `loop.test.mjs`: after a restore, the briefing contains `the user put the undone publication back online` and `They are on the site now.`, and not `undid`.

- [ ] **Step 2: Run** `node --test packages/functions/editor/test/publish/trace.test.mjs`. Expected: FAIL, `publications` is undefined.

- [ ] **Step 3: Implement**
  - `emptyState` gains `publications: []`. Read it as `state.publications ?? []` everywhere: a conversation stored earlier has none.
  - `makeUndoPlan().plan()` returns `kind: publication.kind === 'undo' ? 'restore' : 'undo'`, and words its refusals with it: `Cette publication ne peut plus être annulée` or `rétablie`. `nameTaken(name, kind)` in `shared.mjs` does the same, for its two callers. "Il n'y a rien à annuler." becomes "Il n'y a rien à rétablir." for a restore.
  - `planOf` returns `kind` (`'publish'`, or the kind of the undo plan) and `pageCount: found.changes.pages.length`. The intent takes both from the plan, plus `after`, the id of the last message or null at that moment, because messages may follow before an interrupted publication is finished. The argument of `perform` stays `'publish'` or `'undo'`: a restore runs the same way as an undo.
  - `summaryOf({ kind: 'restore' })` is `content: rétablissement de la dernière publication`.
  - `finish` writes `pageCount` in the record, and adds the entry in the same `store.update` that empties the draft, unless an entry with that id exists. An intent stored before this change has no `after`: use the last message of the state.
  - `makeView` returns `publications`, `panel.kind` from the undo plan, and `panel.pageCount` (`last.pageCount ?? null` when published).
  - `publicationNote` for a restore: `Since the last message, the user put the undone publication back online.`

- [ ] **Step 4: Run** `yarn --cwd packages/functions/editor test` and `yarn --cwd packages/functions/editor lint`. Expected: PASS. Existing assertions on the whole view gain the new fields.

- [ ] **Step 5: Commit** `feat(editor): keep a trace of publications in the conversation`

### Task 2: Pictures and file types in the description of the changes

**UI items:** UI-24
**Depends on:** Task 1

**Files:**
- Modify: `packages/functions/editor/lib/files/types.mjs`, `lib/panel/changes.mjs`, `lib/publish/draft.mjs`, `lib/publish/undo.mjs`
- Test: `packages/functions/editor/test/files/types.test.mjs`, `test/panel/changes.test.mjs`, `test/publish/publish.test.mjs`, `test/publish/undo.test.mjs`

**Interfaces:**
- Consumes: `kind` of the undo plan (Task 1); `uploads.viewLink(fileId, variant)`.
- Produces: `isPicture(name): boolean` in `types.mjs`, true for JPEG, PNG, GIF and WebP; `describeChanges` accepts `pictureUrl` on an item of `addedFiles` and returns `picture` and `photo.*.file` as in Contracts.

- [ ] **Step 1: Write the failing tests**

In `changes.test.mjs`:

```js
// added files are named with their type
[{ op: 'ins', text: 'rapport-2.pdf (PDF, 1,5 Mo)' }], [{ op: 'del', text: 'vieux.pdf (PDF, 2 Ko)' }]
// an added picture
addedFiles: [{ name: 'nuage.png', size: 2048, variant: 'original', pictureUrl: 'https://p/1' }]
// its change: segments [{ op: 'ins', text: 'nuage.png (Image, 2 Ko)' }], picture { url: 'https://p/1' }
// without pictureUrl the change has no `picture`
```

`'the new home page photo is not listed a second time among the files'`: an added item with `variant: 'photo.jpg'` and a changed portrait gives `count === 1`, no page `files`, `photo.after.file === 'nouvelle.jpg (Image, 2 Ko)'` and `photo.before.file === 'photoweb.jpg'`. The same holds for a removed item with `variant: 'photo.jpg'`. When the portrait did not change, the item is listed.

In `publish.test.mjs`, with an attached and linked file: a ready PNG of 10 × 1024 × 1024 bytes has `picture.url` equal to `https://private/files/f1/original?signed`; one byte more has none; neither has a PDF, nor a PNG that is not ready.

In `undo.test.mjs`: `'restoring a publication shows its photo from the private copy'`: publish a `set_photo`, undo it, `previewUndo()`; `photo.after.url` is `https://private/files/f1/photo.jpg?signed`. And `'an undo gives no picture preview'`: after publishing a linked PNG, no change of the preview has `picture`, and neither has the restore that follows.

- [ ] **Step 2: Run** `yarn --cwd packages/functions/editor test`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement**
  - The type in the text is `Image` for a picture, as in the message box, else the label of `typeOf(name)`, else `Fichier`.
  - `currentDraft` sets `pictureUrl` for a ready item of variant `original` that is a picture of at most `10 * 1024 * 1024` bytes, so that the list does not wait for a long download.
  - An item of variant `photo.jpg` is left out of the files only when the photo change is shown.
  - `file` of a side is the name, type and size when the item is among the added or removed files, else the decoded last part of its address.
  - For a restore, the undo plan passes `photoUrls.after` from the private copy of the item of variant `photo.jpg` in `place`.

- [ ] **Step 4: Run** `yarn --cwd packages/functions/editor test` and `yarn --cwd packages/functions/editor lint`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(editor): describe added pictures and file types in the changes`

### Task 3: Settings in the function

**UI items:** none
**Depends on:** Task 1

**Files:**
- Create: `packages/functions/editor/lib/store/settings.mjs`
- Modify: `packages/functions/editor/lib/app.mjs`, `lib/http/routes.mjs`, `index.mjs`, `test/helpers/http.mjs`
- Test: `packages/functions/editor/test/store/settings.test.mjs` (new), `test/http/routes.test.mjs`, `test/store/sweep.test.mjs`

**Interfaces:**
- Produces: `makeSettings({ bucket })` returning `read(account): Promise<{ enter }>` and `write(account, { enter }): Promise<{ enter }>`; the two routes of Contracts; `createApp` takes `settings`; the verified claims are on the Hono context as `c.get('claims')`.

- [ ] **Step 1: Write the failing tests**

```js
// settings.test.mjs, on makeFakeBucket
await settings.write('user1', { enter: 'send' })
assert.deepEqual(await settings.read('user1'), { enter: 'send' })
assert.deepEqual(await settings.read('user2'), { enter: 'newline' })
assert.deepEqual((await bucket.getJson('settings/user1.json')).value, { enter: 'send' })
// a stored value that is not known, such as { enter: 'x' }, reads as { enter: 'newline' }
```

`routes.test.mjs`: two tokens, `issuer.token({ sub: 'user1' })` and `issuer.token({ sub: 'user2' })`, keep apart settings; a body `{ enter: 'send', account: 'user2', sub: 'user2' }` sent by `user1` changes only `user1`; `'x'`, `null`, `['send']` and a missing value each give 422 with code `refused` and store nothing; no session gives 401 on both routes; a bucket that fails gives 500 on `GET /api/settings` and leaves `GET /api/state` at 200. `POST /api/discard` leaves the setting. `sweep.test.mjs`: at 90 days, `settings/user1.json` is still there.

- [ ] **Step 2: Run** `node --test packages/functions/editor/test/store/settings.test.mjs`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement** the store (key `settings/<account>.json`, plain write: the last choice wins), `c.set('claims', claims)` in the session middleware, the routes with `c.get('claims').sub`, and the wiring in `index.mjs`. Refusal reason: `Ce réglage n'existe pas.` The setting is not part of the state, so that a failure to read it never keeps the page from opening.

- [ ] **Step 4: Run** `yarn --cwd packages/functions/editor test`, then `lint` and `build` in the same way. Expected: PASS.

- [ ] **Step 5: Commit** `feat(editor): keep the setting of the Enter key per account`

### Task 4: Wording of the assistant

**UI items:** none
**Depends on:** none

**Files:**
- Modify: `packages/functions/editor/instructions.md`, `lib/assistant/tools.mjs` (note of `show_undo`), `evals/requests.mjs` (message at line 237)
- Test: `packages/functions/editor/test/assistant/instructions.test.mjs`, `test/assistant/tools.test.mjs` (new)

- [ ] **Step 1: Write the failing tests**

```js
test('the assistant sends the user below its answer, not to a panel', () => {
  assert.doesNotMatch(text, /panel|panneau|à droite/i)
  assert.match(text, /vérifier ci-dessous/)
})
// tools.test.mjs, on makeActions({ operations: [], previewUndo: async () => {} }): the note of show_undo does not match /panel/i and still says that nothing changes until the user clicks
```

- [ ] **Step 2: Run** `node --test packages/functions/editor/test/assistant/instructions.test.mjs`. Expected: FAIL on the first assertion.

- [ ] **Step 3: Reword** every such mention in `instructions.md`: the changes are shown under the answer, as before and after. The model sentence becomes "J'ai préparé le changement ; vous pouvez le vérifier ci-dessous, puis cliquer sur Publier." Add to the point on `show_undo`: when the last publication was itself undone, `show_undo` shows what would be put back online, and the assistant then says "rétablir", not "annuler". Note of `show_undo`: `What would change is now shown at the end of the conversation. Nothing changes on the site until the user clicks.`

- [ ] **Step 4: Run** `yarn --cwd packages/functions/editor test` and `yarn --cwd packages/functions/editor lint`. Expected: PASS. The evaluations with the real model are run by hand by the owner before deployment: `yarn --cwd packages/functions/editor evals`.

- [ ] **Step 5: Commit** `feat(editor): point the user below the answer instead of to a panel`

### Task 5: The public site's icon

**UI items:** UI-28
**Depends on:** none

**Files:**
- Create: `packages/editor/site-icons.js` (Vite plugin)
- Modify: `packages/editor/vite.config.js`
- Test: `packages/editor/src/build.test.js`

**Interfaces:**
- Produces: `siteIcons(): Plugin`; `/favicon.svg`, `/favicon.ico` and `/apple-touch-icon.png` at the root of the build and of the development server.

- [ ] **Step 1: Write the failing test**, sharing one build with the existing test (build in `beforeAll`, remove in `afterAll`):

```js
test('the icons of the public site are files of the build, never data: addresses', () => {
  for (const name of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png'])
    expect(readFileSync(join(outDir, name)).equals(readFileSync(join(root, '../website/public', name)))).toBe(true)
  expect(html).toMatch(/<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg"/)
  expect(html).toMatch(/<link rel="icon" type="image\/x-icon" href="\/favicon\.ico"/)
  expect(html).toMatch(/<link rel="apple-touch-icon" href="\/apple-touch-icon\.png"/)
  expect(html).not.toContain('data:')
})
```

- [ ] **Step 2: Run** `yarn --cwd packages/editor test src/build.test.js`. Expected: FAIL, no such file.

- [ ] **Step 3: Implement** the plugin, reading the three files from `../website/public/`: `generateBundle` emits them under their own names, `configureServer` serves them, and `transformIndexHtml` with `order: 'post'` adds the links, so that Vite does not process them and inline the SVG. A missing file fails the build. A comment says why the links are not in `index.html`.

- [ ] **Step 4: Run** `yarn --cwd packages/editor test` and `yarn --cwd packages/editor lint`. Expected: PASS. Then `yarn --cwd packages/editor dev`, open `http://localhost:4322/?etat=accueil` in a browser and see the icon in the tab. This proves UI-28 together with the test.

- [ ] **Step 5: Commit** `feat(editor): use the public site's icon on the editing page`

### Task 6: Order of the conversation

**UI items:** none
**Depends on:** none

**Files:**
- Create: `packages/editor/src/flow.js`
- Test: `packages/editor/src/flow.test.js`

**Interfaces:**
- Consumes: the state view of Contracts.
- Produces:
  - `flowOf(state): Item[]`, where an item is `{ type: 'message', id, message }`, `{ type: 'trace', id, publication }` or `{ type: 'block', id: 'block' }`, with at most one block.
  - `momentOf(state, working): { asked, kind, lastPublished, failed, publishing }`: number of the user's messages, `panel?.kind ?? null`, id of the last entry of `publications` or null, `panel?.error === 'failed'`, `working === 'publish'`.
  - `goesToEnd(before, now): boolean` and `focusesTitle(before, now, inMessageBox): boolean`, on two moments; `before` is null at first.

Rules of `flowOf`:

- Each publication comes right after the message named by `after`; with `after: null` before the first message; with an unknown id at the end. Several after one message keep their order.
- Panel `published`: the block takes the place of the entry with the id `panel.publication.id`, or comes at the end when there is none.
- Panel `draft`: the block comes right after the last of these: an answer of the assistant, a trace, a user message with `failed`. When there is none, it comes first.
- Panel `undo` or `restore`: the block comes at the end, but before a last item that is a user message without `failed`, which is being answered.
- No panel: no block.

- [ ] **Step 1: Write the failing tests.** Compare `flowOf(state).map(({ id }) => id)`, with `u*` for the user, `a*` for the assistant, `p*` for publications:

| Case | Expected |
|---|---|
| draft, `u1 a1` | `u1 a1 block` |
| draft, `u1 a1 u2` (being answered) | `u1 a1 block u2` |
| draft, `u1 a1 u2 a2` | `u1 a1 u2 a2 block` |
| draft, `u1 a1 u2` with `u2.failed` | `u1 a1 u2 block` |
| draft, `p1` after `a1`, then `u2 a2` | `u1 a1 p1 u2 a2 block` |
| draft, `p1` after `u2` failed | `u1 a1 u2 p1 block` |
| draft, only `u1`, being answered | `block u1` |
| published `p1` after `a1`, then `u2 a2` | `u1 a1 block u2 a2` |
| published `p2` after `a1`, `p1` after `a1` | `u1 a1 p1 block` |
| published, `publications: []` or missing | `u1 a1 block` |
| undo, `p1` after `a1`, then `u2 a2` | `u1 a1 p1 u2 a2 block` |
| undo, then `u3` being answered | `… p1 u2 a2 block u3` |
| restore, `p1 p2` after `a1` | `u1 a1 p1 p2 block` |
| no panel, `p1` after null | `p1 u1 a1` |

`goesToEnd` is true for: `before` null; `asked` greater; `publishing` changed; `lastPublished` changed; `kind` becomes `undo` or `restore`. It is false for a new answer, a new draft, `undo` back to `published`, and `failed` alone.

`focusesTitle` is true, also with `inMessageBox`, for: `lastPublished` changed; `failed` that appears; `failed` still there when `publishing` ends. It is true only without `inMessageBox` when the kind goes to or from `undo` or `restore`, with a panel still there. It is false for: `before` null; `null` to `draft`; `published` to `draft`; and `draft` to `published` with the same `lastPublished`, which is an answer that took the last change out of the draft. `goesToEnd` is false for that last case too.

- [ ] **Step 2: Run** `yarn --cwd packages/editor test src/flow.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the four functions, without React or the DOM.
- [ ] **Step 4: Run** the same command, then `yarn --cwd packages/editor lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): order messages, publications and changes in one flow`

### Task 7: One column, with the changes under the answer

**UI items:** UI-1, UI-2, UI-3, UI-4, UI-5, UI-6, UI-7, UI-8, UI-9, UI-10, UI-11, UI-12, UI-13, UI-18, UI-19, UI-29, UI-30
**Depends on:** Task 1, Task 6

**Files:**
- Rename: `packages/editor/src/components/Panel.jsx` to `Block.jsx`, `Panel.test.jsx` to `Block.test.jsx`, `src/styles/panel.css` to `block.css`, `src/dev/states/panel.js` to `block.js`
- Modify: `src/App.jsx`, `src/components/Conversation.jsx`, `Message.jsx`, `ChangeList.jsx`, `src/styles/layout.css`, `src/styles/conversation.css`, `src/dev/DevApp.jsx`, `src/dev/states/conversation.js`, `src/dev/states/home.js`
- Test: `src/components/Block.test.jsx`, `Conversation.test.jsx`, `src/App.test.jsx`, `src/dev/DevApp.test.jsx`, `src/styles/styles.test.js`

**Interfaces:**
- Consumes: `flowOf`, `momentOf`, `goesToEnd`, `focusesTitle` (Task 6); `panel.pageCount` (Task 1).
- Produces:
  - `Block({ state, working, problem, placing, deployment, actions, initialConfirm, takesFocus })`, a `section` named "Changements". `takesFocus` is a number that grows each time the title must get the focus.
  - `Conversation({ state, progress, working, onRetry, block })`: `block` is a function of `takesFocus` that returns the `<Block>`, rendered at its place in the flow under the constant key `block`, so that it is never remounted when it moves.
  - A development state may have `then: '<id>'`: the bar then shows a button "Suite" that gives the page the properties of that state without a new frame, as an arriving answer does.

- [ ] **Step 1: Write the failing tests**

`Conversation.test.jsx`: replace the tests on aligning a tall answer and on `scrollIntoView` by positions, with the existing `geometry` helper:

```js
test('the page opens at the end of the conversation', ...)          // scrollTop === scrollHeight
test('an answer goes to the end when the end was in view', ...)     // scrollTop 600 of 1000 - 400, then the end
test('an answer does not move someone who scrolled up', ...)        // scrollTop 100 stays 100
test('their own message, a publication and an undo to confirm go to the end from anywhere', ...)
test('a change of size goes to the end only when the end was in view', ...) // stub ResizeObserver, call its callback
test('below 900 px the page itself goes to its end', ...)           // document.documentElement
test('the block follows the last answer, and stays above a request being answered', ...)
  // the order of the headings and texts in the DOM; the same <section> node before and after the answer
test('while publishing the conversation does not show the assistant at work', ...)
  // Shell with working 'publish' and a progress label: no 'Assistant' turn at work, role=status is empty
test('an arriving answer with changes leaves the focus in the message box', ...)
```

`Block.test.jsx`: keep the existing tests, adapted to the `section` and to `pageCount`, and add:

```js
test('the failure is just above the buttons and the list keeps its title', ...)
  // heading "La publication n'a pas abouti" and its text are inside .foot, before "Réessayer";
  // "Ce qui va changer" is still the first heading
test('the request to check again is just above Publier', ...)       // role status inside .foot
test('the title gets the focus without scrolling', ...)             // focus called with { preventScroll: true }
test('publishing goes on being told just above the buttons for a large file', ...)
test('the red button comes first and there is never more than one', ...)
test('without a number of pages only the changes are counted', ...) // "6 changements." with pageCount null
```

`styles.test.js`: replace the last test by: no file under `src/styles/` has `position: sticky` or `position: fixed`; `block.css` has no `overflow: auto` or `overflow: scroll`; `.langs` uses `repeat(auto-fit, minmax(min(380px, 100%), 1fr))`.

`DevApp.test.jsx`: "Suite" changes the state and keeps the same message box node.

- [ ] **Step 2: Run** `yarn --cwd packages/editor test`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement the structure.** `.log` is the only scroll area on wide screens, over the full width so that its bar is at the edge of the window, with one inner column. `Shell` gives `Conversation` the progress only when the work is not a publication, and keeps its state object with `useMemo`, so that typing does not count as new content. In the block: title, count and list, then a foot with, in this order, the progress of a large file, the failure or the request to check again, a problem, the reason to wait, and a row with the red button and the quiet one. On failure the focus goes to the failure's title in the foot. A block that does not directly follow an answer of the assistant has the "Assistant" label above it, as in the mock.

- [ ] **Step 4: Implement the scrolling.** After each change of the state, the progress or the work, compare the moments: go to the end if `goesToEnd`, or if the end was in view just before. "In view" means at most 40 px from the end, measured when the user scrolls. A `ResizeObserver` on the scroll area and its column does the same when a size changes, where the browser has one. Going to the end sets `scrollTop` to `scrollHeight`, on the scroll area or, when the page itself scrolls, on the document.

- [ ] **Step 5: Implement the styles** from the mock: column of 1120 px, answers and lists at most 75ch wide, the user's message on the right with `max-width: min(75ch, 80%)` (92% below 900 px), block on `--paper` with a 1 px border and 6 px corners, inner padding 26 px 28 px 8 px, title 27 px, foot 14 px 28 px with a border on top, 28 px between the buttons, red button at least 300 px wide and 60 px high (full width below 900 px). A page of changes is a `section` with its languages in `.langs`.

- [ ] **Step 6: Update the development states.** Labels start with "Changements :" instead of "Panneau :". Give the states with a block real messages before it. `pret-reponse` has the request being answered and `then: 'deplace'`; the new state `deplace` has the answer and a longer list. Ids and labels must not be words the page itself uses in its code, because `src/build.test.js` looks for them in the build.

- [ ] **Step 7: Run** `make check-editor`. Expected: PASS.

- [ ] **Step 8: Check in a real browser** with `yarn --cwd packages/editor dev`, at 1366 × 768, 1920 × 1080 and 390 × 844:
  - `?etat=pret-long`: on opening, "Publier" is fully in view, and `document.documentElement.scrollWidth <= innerWidth`.
  - `?etat=pret-reponse`, "Suite" at the end: "Publier" is in view under the new answer. Again after scrolling up by 300 px: what is on the screen does not move.
  - With "Publier" in view, make the window lower: it stays in view.
  - Keyboard only: every button can be reached, in the order of the screen.

  The tests above prove UI-4, UI-5, UI-10 to UI-13, UI-18 and UI-19; this step proves UI-6 to UI-9 and UI-29. The reviewer judges UI-1, UI-2 and UI-3 against the mock, and the announcements of UI-30.

- [ ] **Step 9: Commit** `feat(editor): show the changes inside the conversation`

### Task 8: Published, undone and restored

**UI items:** UI-12, UI-14, UI-15, UI-16, UI-17
**Depends on:** Task 1, Task 6, Task 7

**Files:**
- Create: `packages/editor/src/words.js`, `packages/editor/src/components/Trace.jsx`
- Modify: `src/components/Block.jsx`, `src/components/Conversation.jsx`, `src/styles/block.css`, `src/dev/states/block.js`
- Test: `src/words.test.js`, `src/components/Block.test.jsx`, `src/components/Conversation.test.jsx`

**Interfaces:**
- Produces: `amount({ count, pageCount })` (`"6 changements sur 2 pages"`, `"1 changement sur 1 page"`, `"6 changements"` when `pageCount` is null or missing); `RESULT[kind]` for publications; `CONFIRM[kind]` for `draft`, `undo` and `restore`; `Trace({ publication })`.

Words, exactly:

| | publish | undo | restore |
|---|---|---|---|
| Title of the result and of the trace | Publié | Publication annulée | Publication rétablie |
| Button of the result | Annuler cette publication | Rétablir cette publication | Annuler cette publication |
| Note under it | Le site reviendra comme avant. Vous verrez d'abord ce qui change. | La publication sera remise en ligne. Vous verrez d'abord ce qui change. | as for publish |
| Reason to wait | Attendez la fin de la réponse pour annuler cette publication. | Attendez la fin de la réponse pour rétablir cette publication. | as for publish |

| | draft | undo | restore |
|---|---|---|---|
| Title of the block | Ce qui va changer | Ce qui va revenir comme avant | Ce qui va être remis en ligne |
| Red button | Publier | Annuler la publication | Rétablir la publication |
| While it runs | Publication en cours… | Annulation en cours… | Rétablissement en cours… |
| Failure | La publication n'a pas abouti | L'annulation n'a pas abouti | Le rétablissement n'a pas abouti |
| Reason to wait | Attendez la fin de la réponse pour publier. | … pour annuler la publication. | … pour rétablir la publication. |
| Quiet button | Tout abandonner | Ne rien changer | Ne rien changer |

The red button says "Réessayer" after a failure, for all three. The text under the failure, the sentences on the state of the site and "Si l'ancien texte apparaît encore…" stay as they are.

- [ ] **Step 1: Write the failing tests:** `amount` in its four forms; for each kind, the title, buttons, waiting reason, running label and failure title in the rendered block; "Rétablir cette publication" calls `actions.previewUndo`, and "Rétablir la publication" calls `actions.undo` with the version; no red button in a result; a trace is one line `Publié · 6 changements sur 2 pages` without a button or a link; a conversation with a publication, a later draft and an undo shows the traces at their places and one block; after a publication the title of the result has the focus.
- [ ] **Step 2: Run** `yarn --cwd packages/editor test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** The result has "Voir le site" and the button for the undo side by side, as in the mock, and no list. The check mark stays an SVG hidden from screen readers. "Voir le site" stays dark and is never red.
- [ ] **Step 4: Add the development states** `annule`, `retablissement`, `retabli`, and `publie-puis-demande` (a trace, then a new request and its changes); `annulation` has the trace of its publication.
- [ ] **Step 5: Run** `make check-editor`. Expected: PASS. The tests prove UI-12 and UI-14 to UI-17; the reviewer judges their look against the mock. The mock does not draw the block that confirms a restore: it looks like the one that confirms an undo.
- [ ] **Step 6: Commit** `feat(editor): show each publication where it happened and name a restored one`

### Task 9: Previews of pictures

**UI items:** UI-22, UI-23, UI-24
**Depends on:** Task 2, Task 5, Task 7, Task 8

**Files:**
- Create: `packages/editor/src/components/Picture.jsx`
- Modify: `src/components/ChangeList.jsx`, `PhotoChange.jsx`, `src/styles/block.css`, `src/dev/states/block.js`
- Test: `src/components/ChangeList.test.jsx` (new), `src/components/Block.test.jsx`

**Interfaces:**
- Consumes: `picture` and `photo.*.file` (Task 2).
- Produces: `Picture({ url, alt, fallback })`: the picture in a frame of fixed size, or `fallback` when it cannot be loaded.

- [ ] **Step 1: Write the failing tests:** a change with `picture` shows its text, then an image whose text alternative is the file's name; after an `error` event of that image only the text is left, and with a new `url` the image is tried again; a change without `picture` has no image; a photo has two images with their labels, and a side that fails shows its `file` text; a side without `url` still says "Aucune photo"; file cards in the message box and in sent messages have no image.
- [ ] **Step 2: Run** `yarn --cwd packages/editor test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Every frame is 180 × 180 px from the start, so that a picture that finishes loading moves nothing, with `object-fit: scale-down` so that nothing is cropped or enlarged. The two photos are side by side and wrap when there is no room. No lazy loading: the private links end after 15 minutes.
- [ ] **Step 4: Update the development states:** `photo`, and a new `fichiers` with a photo, a spreadsheet, a ZIP file, a picture with a preview, one of 12 Mo without, and one whose address does not exist. Use `/apple-touch-icon.png` and `/favicon.svg` as sample pictures.
- [ ] **Step 5: Run** `make check-editor`. Expected: PASS. In a browser, `?etat=fichiers` with a slow network: "Publier" does not move while the pictures load. The tests prove UI-22 to UI-24; the reviewer judges the size and place of the previews.
- [ ] **Step 6: Commit** `feat(editor): preview added pictures in the list of changes`

### Task 10: Message box

**UI items:** UI-2, UI-20, UI-21, UI-24, UI-29
**Depends on:** Task 7

**Files:**
- Modify: `packages/editor/src/components/Composer.jsx`, `src/styles/layout.css`, `src/styles/conversation.css`, `src/dev/states/conversation.js`
- Test: `src/components/Composer.test.jsx`, `src/styles/styles.test.js`

**Interfaces:**
- Produces: in the form, in this order: the box, a group `.side` with "Joindre un fichier" then "Envoyer", the attached files, the messages about problems.

- [ ] **Step 1: Write the failing tests:** the order above in the DOM; in `layout.css`, the rule of `.compose textarea` has `height: 116px`, `resize: none` and `overflow: auto`, and no rule gives a `min-height` to it, on the home screen either.
- [ ] **Step 2: Run** `yarn --cwd packages/editor test`. Expected: FAIL.
- [ ] **Step 3: Implement.** One markup for both screens, because the box must keep its focus and text when the first message leaves the home screen; only the styles differ. In the conversation the two buttons are stacked, 8 px apart, 12 px to the right of the box. On the home screen, and below 900 px, they are in a row under the box. Home screen, box and conversation share the 1120 px column.
- [ ] **Step 4: Add the development state** `message-long`: seven lines of text and an attached file.
- [ ] **Step 5: Run** `make check-editor`. Expected: PASS. In a browser at 1366 × 768 and 390 × 844, `?etat=message-long`: the box shows three lines and scrolls inside, and nothing scrolls sideways. This proves UI-20, UI-21 and UI-29; the reviewer judges UI-2.
- [ ] **Step 6: Commit** `feat(editor): give the message box a fixed height and put its buttons beside it`

### Task 11: "Réglages" and the Enter key

**UI items:** UI-25, UI-26, UI-27, UI-30
**Depends on:** Task 3, Task 7, Task 8, Task 9, Task 10

**Files:**
- Create: `packages/editor/src/components/Dialog.jsx`, `src/components/Settings.jsx`, `src/dev/states/settings.js`
- Modify: `src/api/client.js`, `src/useEditor.js`, `src/App.jsx`, `src/components/Header.jsx`, `Confirm.jsx`, `Composer.jsx`, `src/dev/DevApp.jsx`, `src/styles/block.css`, `src/styles/layout.css`, `docs/guide-modifier-mon-site.md`
- Test: `src/components/Settings.test.jsx` (new), `Composer.test.jsx`, `src/App.test.jsx`, `src/useEditor.test.jsx`, `src/api/client.test.js`

**Interfaces:**
- Consumes: the routes of Task 3.
- Produces: `api.settings()`, `api.saveSettings({ enter })`; `useEditor` returns `settings: { enter }` and `actions.saveSettings(next): Promise<string | null>`, null once saved, else the sentence to show; `Dialog({ className, labelledBy, onCancel, children })`, taken out of `Confirm` (opens as a modal, closes with Escape, gives the focus back); `Settings({ value, onSave, onClose })`; `Header({ onSignOut, settings, onSaveSettings, settingsOpen })`; `Composer` takes `enter`.

- [ ] **Step 1: Write the failing tests**

`Composer.test.jsx`, with `enter="send"`:

```js
// 'a{Enter}' sends once and leaves no new line; 'a{Shift>}{Enter}{/Shift}b' gives 'a\nb' and sends nothing
// Ctrl+Enter and Cmd+Enter send with both values; Enter alone with 'newline' only adds a line
// Enter on an empty box: "Écrivez d'abord ce que vous voulez changer."; on 20,001 characters: the explanation, text kept
// Enter while `disabled`, or while a file is being sent: nothing is sent, the text is the same, no alert, also when the box is empty
fireEvent.keyDown(box, { key: 'Enter', isComposing: true })  // not sent
fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 })       // not sent: Safari ends a composition this way
fireEvent.keyDown(box, { key: 'Enter', repeat: true })       // not sent, and no new line
```

`Settings.test.jsx`: the window is named "Réglages", with one group "Quand vous écrivez un message, la touche Entrée :" of two radio buttons; the current value is checked and has the focus; "Annuler" and Escape close without saving; "Enregistrer" calls `onSave({ enter: 'send' })` and closes when it gives null; when it gives a sentence, the window stays open, shows it as an alert and keeps the choice; two quick clicks save once.

`App.test.jsx`: the header has exactly "Voir le site", "Réglages", "Se déconnecter"; once "envoie le message" is saved, Enter sends from the home screen; closing the window gives the focus back to "Réglages".

`useEditor.test.jsx`: settings that cannot be read give `{ enter: 'newline' }` and no problem; a failed save keeps the former value; after signing out and in with another account whose settings cannot be read, the value is `'newline'`; an answer for the first account that arrives after the sign-out is ignored.

- [ ] **Step 2: Run** `yarn --cwd packages/editor test`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** The settings are read each time a session starts, next to the state, and go back to the default on sign-out. A session that ended while saving shows the sign-in, as for every other call. Copy:
  - Choice `newline`: "va à la ligne", with "Pour envoyer, cliquez sur « Envoyer »."
  - Choice `send`: "envoie le message", with "Pour aller à la ligne, appuyez sur Maj + Entrée."
  - Failure: "Votre choix n'a pas pu être enregistré. Réessayez dans un instant.", or the page's existing sentence when the connection is cut.
  - Window at most 520 px wide, styled as in the mock.

  "Réglages" is in the header of every screen of a signed-in user, also when the first load failed.

- [ ] **Step 4: Add the development states** `reglages` and `reglages-echec`, with the window open; the second one fails to save.

- [ ] **Step 5: Update `docs/guide-modifier-mon-site.md`** (French, plain words): the changes are shown "juste en dessous de sa réponse" instead of "dans le panneau de droite"; in "Annuler", the conversation shows what will come back, and an undone publication can be put back with « Rétablir cette publication »; one or two sentences on « Réglages », at the top of the page, to choose what the Enter key does. `grep -n "panneau\|à droite" docs/guide-modifier-mon-site.md` finds nothing.

- [ ] **Step 6: Run** `make check-editor`. Expected: PASS. In a browser: open, change and save "Réglages" with the keyboard only. The tests prove UI-25 to UI-27 and the keyboard part of UI-30; the reviewer judges the look of the window.

- [ ] **Step 7: Commit** `feat(editor): let each user choose what the Enter key does`
