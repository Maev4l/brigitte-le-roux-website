# Editor Assistant Implementation Plan

**Goal:** A private French web page where the user changes the site by conversation, checks the before and after, and publishes with one click.

**Architecture:** A React page in a private S3 bucket and a Hono function behind a Lambda function URL share one CloudFront distribution at `edition.brigitte-le-roux.com`. The function streams progress while it works, keeps the conversation and the draft in a private S3 bucket, and commits to GitHub through the existing GitHub App. The draft is a list of operations replayed on the current `main`, so that a change made elsewhere never gets lost or overwritten.

**Tech Stack:** Node 24, plain JavaScript, Hono, Lambda Web Adapter, Bedrock Converse, React 18, Vite 8, Vitest, `node --test`, Terraform, Oxlint.

**Spec:** docs/superpowers/specs/2026-12-21-editor-assistant-design.md
**Built:** yes

## Checks

- `yarn --cwd packages/website test:schema`
- `terraform -chdir=packages/infrastructure fmt -check -recursive`
- `make check-website` (created by Task 1)
- `make check-functions` (created by Task 1)
- `make check-editor-function` (created by Task 1)
- `make check-editor` (created by Task 1)
- `make check-infra` (created by Task 1)

## Global Constraints

- Lambda only. Nothing may depend on memory kept between requests; module-level caches are allowed only for data that can be fetched again.
- Two new packages: `packages/editor` and `packages/functions/editor`. No yarn workspaces, no root `package.json`. Exact dependency versions, a committed `yarn.lock` per package.
- Plain JavaScript, ES modules, arrow functions, Oxlint. No TypeScript.
- Code, comments and logs in English; comments say why. Text the user reads is in French.
- The user never reads: commit, branch, YAML, Markdown, slug, JSON.
- Model setting: `eu.anthropic.claude-sonnet-4-6`. Only `lib/assistant/model.mjs` knows about Bedrock.
- Development port of the page: 4322.
- Nothing may depend on the CMS site, its distribution, its user pool, `github-gateway`, `media-manager` or the S3 upload key. The CMS files stay unchanged.
- Logs hold action names, outcomes, durations and token counts only.
- No concrete e-mail address in any committed file, not even a placeholder address. Call the person "the user" in code, comments and documents.
- Do not edit `README.md`, `AGENTS.md`, `CLAUDE.md` or `PRODUCT.md` in any task.
- One commit per task, Conventional Commits.

## Decisions

- **Long answers:** the function streams server-sent events on the POST that starts the work. Lambda does not stop when the browser disconnects, so the work finishes and the page finds the result with `GET /api/state`.
- **Entry point:** a function URL (`RESPONSE_STREAM`, `AWS_IAM`) that only CloudFront can call, through an origin access control. That control replaces the `Authorization` header and needs the SHA-256 of each POST body, so the session travels in `x-session` and the page sends `x-amz-content-sha256`.
- **Hosting:** S3 and CloudFront. The certificate must therefore be in **`us-east-1`**.
- **Session:** the function checks the Cognito access token itself, on every request.
- **Editing:** text is replaced at its exact position in the file. Files are never re-serialized, which is what makes R20 hold.
- **Photo reduction:** the browser makes the reduced JPEG when an image is attached, and the function verifies it. This avoids a native image library in the function.
- **Deployment state:** read from the GitHub Actions run of the commit. The repository is public, so the GitHub App needs no new right.
- **Styling:** plain CSS with the public site's variables, as on the public site and in the mock.
- **Cleaning (R3):** a daily scheduled event calls the same function. A bucket lifecycle rule cannot do this, because the age of a file is not the age of the conversation.

## Review Focus

1. The same message sent twice, by a double click or a retried request: it must appear and be answered once (Task 12).
2. Text the assistant quotes with ordinary spaces or straight quotes where the page has `&nbsp;`, U+00A0 or typographic quotes: refused with the exact text of the page in the explanation, never applied to a wrong place (Task 4).
3. The user closes the page while the assistant works or while publishing: on return, the finished answer or the true publication state is shown (Tasks 7, 10 and 12).
4. A file name that is empty once cleaned, or that differs from an existing one only by accents: a usable, free name is given (Task 8).
5. An empty message, or a text of several hundred thousand characters pasted in the box: the first cannot be sent, the second gets a plain explanation and is kept in the box (Tasks 12 and 17).

## Contracts

Used by several tasks. Names and shapes are fixed here.

**State view**, returned by `GET /api/state` and by the last event of every stream:

```js
{
  version: 'sha256…',             // what "Publier" and "Annuler la publication" send back
  messages: [{ id, from: 'user' | 'assistant', text, files: [FileView], failed: false }],
  attachments: [FileView],        // attached, not sent yet
  busy: null | { kind: 'answer' | 'publish', label },
  panel: null | {
    kind: 'draft' | 'undo' | 'published',
    count: 6,
    pages: [{ id: 'home', title: "Page d'accueil", locales: [{ locale: 'fr', label: 'Français', count: 2, changes: [Change] }] }],
    error: null | 'failed',       // UI-15
    notice: null | 'updated',     // R22, R24: check again
    publication: null | { id, at, kind: 'publish' | 'undo', canUndo },
  },
  limitReached: false,
}
// FileView: { id, name, type, size, status: 'uploading' | 'ready' }
// Change:   { id, kind: 'text' | 'added' | 'removed' | 'photo' | 'file', label, segments: [{ op: 'same' | 'del' | 'ins', text }],
//             photo: null | { before: { url, label }, after: { url, label } } }
// Texts shared by the whole site use page id 'shared', title 'Textes communs à tout le site'.
// Files use page id 'files', title 'Fichiers', with locale null and label ''.
```

**Routes:**

| Route | Body | Answer |
|---|---|---|
| `GET /api/state?open=1` | | state view; `open=1` only when the page opens (R2) |
| `POST /api/messages` | `{ clientId, text, fileIds }` | stream |
| `POST /api/messages/retry` | `{}` | stream |
| `POST /api/publish` | `{ version }` | stream |
| `POST /api/undo/preview`, `DELETE /api/undo/preview` | `{}` | state view |
| `POST /api/undo` | `{ version }` | stream |
| `POST /api/discard` | `{}` | state view |
| `POST /api/files` | `{ name, size, photoSize }` (`photoSize` null unless an image) | `{ id, name, partSize, parts, photo: null \| { url } }` |
| `GET /api/files/:id/links?parts=1,2` | | `{ links: [{ part, url }] }` |
| `GET /api/files/:id/missing` | | `{ parts: [3, 4] }` |
| `POST /api/files/:id/complete`, `DELETE /api/files/:id` | `{}` | state view |
| `GET /api/deployment` | | `{ status: 'updated' \| 'updating' \| 'failed' }` |

**Stream events:** `progress { label }`, `placing { name, percent }`, `ping {}` every 10 seconds, `continue {}` (call the same route again), `state <state view>`, `error { code }`. A stream ends with `state`, `continue` or `error`. **Codes**, also used in JSON errors as `{ code }`: `session` (401), `busy` (409), `stale` (409), `limit` (429), `too-long` (413), `refused` (422, with `reason` in French), `model`, `publish`, `unknown`.

**Environment of the function:** `PRIVATE_BUCKET`, `SITE_BUCKET`, `SITE_ORIGIN`, `GITHUB_REPO`, `GITHUB_APP_SECRETS_PARAM`, `USER_POOL_ID`, `USER_POOL_CLIENT_ID`, `MODEL_ID`, `DAILY_MESSAGE_LIMIT`, `PORT`.

**Snapshot** of the content at one commit: `{ sha, files: Map<path, { source, blob }> }`, with paths from the repository root and `blob` the Git identifier of the file.

**Private bucket:** `state.json`, `usage.json`, `publication.json` (the last one), `publications/<id>.json`, `files/<id>/original`, `files/<id>/photo.jpg`.

**Fakes** live in `packages/functions/editor/test/fakes/` and implement the same interface as the real module. A task that adds a module with outside effects adds its fake.

---

### Task 1: Packages and checks

**UI items:** none
**Depends on:** none

**Files:**
- Create: `packages/functions/editor/{package.json,yarn.lock,.oxlintrc.json,run.sh,index.mjs,lib/app.mjs,instructions.md,test/app.test.mjs}`
- Create: `packages/editor/{package.json,yarn.lock,.oxlintrc.json,index.html,vite.config.js,src/main.jsx,src/App.jsx,src/App.test.jsx,src/test-setup.js}`
- Modify: `Makefile`, `.gitignore` (add `packages/editor/dist/`)

**Interfaces:**
- Produces: `createApp(deps) -> Hono` in `lib/app.mjs`; `make check-*` targets.

- [ ] **Step 1: Write the failing tests.** `app.test.mjs`: `createApp({}).request('/api/health')` answers 200 with `{ ok: true }`. `App.test.jsx`: rendering `<App />` shows the text "Mettre à jour mon site".
- [ ] **Step 2: Create both packages.**
  - Function dependencies: `hono`, `@hono/node-server`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `@aws-sdk/client-bedrock-runtime`, `@aws-sdk/client-ssm`, `@octokit/rest`, `@octokit/auth-app`, `aws-jwt-verify`, `yaml`, `diff`, and `js-yaml` 4.1.1 and `zod` 3.25.76 exactly, because these are the versions the site build uses. Development: `esbuild`, `oxlint`.
  - Page dependencies: `react` and `react-dom` 18.3.1, `aws-amplify`, `uqr`. Development: `vite` 8, `@vitejs/plugin-react`, `vitest`, `jsdom`, `@testing-library/{react,user-event,jest-dom}`, `oxlint`.
  - Function scripts: `lint`, `test` (`node --test 'test/**/*.test.mjs'`), `build`. `build` is the esbuild command of `media-manager` with two differences: the AWS SDK is bundled, not external, so that the deployed version is the tested one, and `--loader:.md=text` is added. `index.mjs` imports `instructions.md` and passes its text to `createApp({ instructions })`; tests read the file from disk.
  - Page scripts: `dev`, `build`, `lint`, `test` (`NODE_OPTIONS=--no-webstorage vitest run`). `vite.config.js`: port 4322 with `strictPort`, and `server.fs.allow` with `searchForWorkspaceRoot(process.cwd())` and `../website/public/fonts`.
  - `run.sh` as in `media-manager`, executable.
- [ ] **Step 3: Add the Make targets.** Each one works in a fresh clone, so it installs first with `yarn --cwd <package> install --frozen-lockfile`:

```make
check-website:          # install, test:schema, test:cms-auth, build
check-functions:        # install and lint github-gateway and media-manager
check-editor-function:  # install, lint, test, build
check-editor:           # install, lint, test, build
check-infra: backend-build  # the bundles must exist: Terraform hashes them, also in validate
	TF_DATA_DIR=.terraform/validate terraform -chdir=packages/infrastructure init -backend=false -input=false
	TF_DATA_DIR=.terraform/validate terraform -chdir=packages/infrastructure validate
```

- [ ] **Step 4: Run** `make check-website check-functions check-editor-function check-editor check-infra`. Expected: all pass, and `packages/functions/editor/dist/editor.zip` contains `index.mjs` and `run.sh`.
- [ ] **Step 5: Commit** `build: add the editor packages and their checks`

### Task 2: One definition of the content rules, and the shared photo

**UI items:** none
**Depends on:** Task 1

**Files:**
- Create: `packages/website/src/content/rules.mjs`, `packages/website/src/content/rules.test.mjs`
- Modify: `packages/website/src/content/config.mjs`, `packages/website/src/lib/identity.mjs`, `packages/website/src/layouts/BaseLayout.astro:22`, `packages/website/package.json` (script `test:rules`), `Makefile` (`check-website` runs it)

**Interfaces:**
- Produces: `makeRules(z) -> { pageSchema, identitySchema, stringsSchema }`. `z` is a parameter because the site gets it from `astro:content` and the function from `zod`; the file imports nothing.

- [ ] **Step 1: Write the failing tests** in `rules.test.mjs`, with `zod` and `js-yaml` from the website's own dependency tree added as exact development dependencies (3.25.76 and 4.1.1): every file in `content/pages/` passes `pageSchema`; `identity.json` passes `identitySchema`; both `i18n/*.json` pass `stringsSchema`; a book without `year` fails; a publication of type `poster` fails; `sameAs: ['orcid']` fails.
- [ ] **Step 2: Move the schemas** unchanged, with their comments, from `config.mjs` and `identity.mjs` into `makeRules`. `stringsSchema` is new: `site` with `title`, `tagline`, `description`, `keywords`, `nav` as a record of strings, `footer` with `affiliation`, `switchLang`. `config.mjs` parses both `i18n` files with it, so that the build enforces it too.
- [ ] **Step 3: Take the share image from the home page (R35).** In `BaseLayout.astro`, `ogImage` becomes `new URL(portrait.src, Astro.site).href`, with `portrait` read from the front matter of `home.<locale>.md`, which `allPages` already loads. A missing portrait throws an error that names the file.
- [ ] **Step 4: Compare the build.** Run `yarn --cwd packages/website build` before and after the change and compare `dist/`. Expected: no difference in any HTML file.
- [ ] **Step 5: Run** `make check-website`, expected pass. **Commit** `refactor(website): share the content rules and take the share image from the home page`

### Task 3: The owner's deployment keeps published files

**UI items:** none
**Depends on:** Task 1, Task 2

**Files:**
- Modify: `packages/website/scripts/deploy.sh`, `packages/website/package.json` (script `test:scripts`), `Makefile` (`check-website` runs it)
- Create: `packages/website/scripts/deploy.test.mjs`

- [ ] **Step 1: Write the failing test.** It runs `deploy.sh` with a `PATH` whose first folder holds stubs of `aws`, `terraform` and `yarn` that write their arguments to a file. Assertions: the `s3 sync` of `dist/data/` has no `--delete`; the `s3 sync` of `dist/` has `--delete` and `--exclude data/*`; no `s3 rm` is called (R32).
- [ ] **Step 2: Remove `--delete`** from the first pass. The comment says why: files the user published are not on the owner's computer, and removing a file from the site is a separate, deliberate act.
- [ ] **Step 3: Run** `make check-website`, expected pass. **Commit** `fix(website): stop deleting published files on local deployment`

### Task 4: Reading and editing content files

**UI items:** none
**Depends on:** Task 1, Task 2

**Files:**
- Create: `packages/functions/editor/lib/content/{errors,page,text,lists,shared}.mjs` one test file for each in `test/content/`, and `test/helpers/content.mjs`, which loads the real content folder as a Snapshot

**Interfaces:**
- Produces, all pure functions on strings:
  - `class EditError extends Error { code, details }`, with an English message written for the assistant.
  - `parsePage(path, source) -> { path, id, locale, address, data, body }`. `id` is `home`, `livres/cigda`; `address` is `/livres/cigda/` or `/en/livres/cigda/`; `data` comes from `js-yaml`, as in the site build.
  - `textFields(page) -> [{ key, value }]`: the editable text of the front matter, outside the lists.
  - `replaceText(source, { find, replace }) -> string`
  - `LISTS`: `books`, `translated_books`, `book_chapters`, `publications`, `technical_reports`, `communications_international`, `communications_national`, `methods` (which is `tiles.methodes.items`).
  - `insertEntry(source, list, index, entry)`, `changeEntry(source, list, index, patch)`, `removeEntry(source, list, index) -> string`. In a patch, `null` removes an optional field.
  - `setField(source, key, value) -> string`, for the photo only.
  - `SHARED_KEYS` and `setShared(path, source, key, value) -> string`

- [ ] **Step 1: Write the failing tests for R20**, on every file in `content/`:

```js
test('replacing a text leaves every other character as it was', () => {
  for (const { source, sample } of samplesOfEveryFile()) { // one body text and one text of each field that occur once
    const edited = replaceText(source, { find: sample, replace: 'REMPLACÉ' });
    assert.equal(edited.replace('REMPLACÉ', sample), source);
  }
});
test('inserting then removing an entry gives back the file', () => {
  for (const { source, list, entry } of everyListOfEveryFile())
    assert.equal(removeEntry(insertEntry(source, list, 1, entry), list, 1), source);
});
```

  A field written without quotes may need quotes for its new value. The sample `REMPLACÉ` does not; a separate test covers `replace: 'Bureau : 812-B # nouveau'` in `tiles.affiliations.note` and checks the parsed value and that only that line changed.
- [ ] **Step 2: Write the failing tests for R9 and R10.**
  - `Bureau 731-E` in `home.fr.md` becomes `Bureau 812-B` in `tiles.affiliations.note`; `731-E` alone is refused with code `ambiguous` and `details.count` 2; an absent text is refused with `not-found`.
  - A text that is there except for `&nbsp;`, U+00A0 or typographic quotes is refused with `not-found`, and `details.closest` is the exact text of the page.
  - A text inside a list entry is refused with `in-list` and names the list.
  - `slug`, `locale`, `page_layout`, `category` and `portrait.src` are not found by `replaceText` (R19).
  - `setShared` accepts in `i18n/*.json`: `footer.affiliation`, `site.description`, `site.keywords`; in `identity.json`: `jobTitle.fr`, `jobTitle.en`, `description.fr`, `description.en`, `knowsAbout.fr`, `knowsAbout.en`, `affiliation`, `sameAs`. `nav.home`, `name` and `site.title` are refused with `not-allowed`.
  - Setting any shared key to its present value gives back the same file, character for character.
- [ ] **Step 3: Implement.** Use `yaml` (`parseDocument` with `keepSourceTokens`) only to find the character range of a node, also for the JSON files, which are valid YAML. Build the new text of that node alone and splice it into the source. A changed scalar keeps its quoting style if the result parses back to the new value, and otherwise gets double quotes. A new entry copies the indentation, field order and quoting of its neighbour, with arrays in the `["Le Roux, B.","Rouanet, H."]` style. In a shared list, unchanged items keep their original text.
- [ ] **Step 4: Run** `make check-editor-function`, expected pass. **Commit** `feat(editor): edit content files without touching the rest`

### Task 5: Operations, checks and replay

**UI items:** none
**Depends on:** Task 4

**Files:**
- Create: `packages/functions/editor/lib/draft/{operations,replay,html,links,identifiers}.mjs`, tests in `test/draft/`

**Interfaces:**
- Consumes: Task 4, and `makeRules` from `packages/website/src/content/rules.mjs` by relative path.
- Produces:
  - `Operation`: `{ id, action, args, summary }`. Actions and arguments:
    - `replace_text { page, edits: [{ locale, find, replace }] }`
    - `set_shared { key, values: { fr, en } | { all } }`
    - `add_entry { list, entries: { fr, en } }`, `change_entry { list, target, patches: { fr, en } }`, `remove_entry { list, target }`. `target` is the identifier, or the position in lists without one.
    - `set_photo { fileId, name, alt }`, with `alt` null to keep the description
  - `prepare(operation, snapshot) -> Operation` fixes everything that must not change later, such as identifiers.
  - `replay(snapshot, operations, { siteFiles, attachments }) -> { files: Map<path, source>, failed: [{ operation, error }] }`. Only changed files are in the map.
  - `apply(snapshot, operations, operation, context) -> { operations, files }`, or throws `EditError` and leaves its input unchanged.
  - `withdraw(snapshot, operations, id, context)`, the same result (R14).
  - `linksIn(source) -> [href]`, used by Task 10.

- [ ] **Step 1: Write the failing tests**, on a snapshot of the real content:
  - R12: `add_entry` with only `fr` is refused with `missing-language`, naming `en`. The same title in both languages is accepted.
  - R16: a publication without `year` is refused, the message names the field, and the operations stay as they were.
  - R17: `<a href>`, `<em>`, `<strong>`, `<br>` pass. Refused in new text: `<script>`, `<img onerror=…>`, `<a onclick=…>`, `<svg>`, `<iframe>`, `javascript:` and `data:` links, `JaVaScript&#58;`, and a Markdown link or image with such an address. A page that already holds another tag can still be edited elsewhere.
  - R18: `/livres/cigda`, `/livres/cigda/`, `/en/livres/`, `/data/MPs%26Globalisation.xls` and an attached file pass; `/livres/absent/`, `/data/absent.pdf` and `https://brigitte-le-roux.com/data/absent.pdf` are refused. Links that were already in the page are not checked again.
  - R19: a new publication by Lebaron and Le Roux in 2026, "Structured Data Analysis and Inference", gets `lebaron-le-roux-2026-structured-data-analysis` in both files; the same one again gets `-2`. A given identifier is refused. For lists without identifiers, a different length or different years by position between the languages are refused with `lists-differ`.
  - R11: for each of the eight lists, one test adds, changes and removes an entry in both languages.
  - R35: `set_photo` changes `portrait.src` to `https://brigitte-le-roux.com/data/<name>` in both home files and leaves `alt`.
  - R14: withdrawing one of two operations gives the result of the other alone; if the other needs it, it is refused with `needed-by`.
  - An operation that no longer fits a changed snapshot is in `failed`, and the others are applied.
- [ ] **Step 2: Implement.** A new entry goes before the first one whose year is not later, found in the French list and used in both. After each operation, every changed file is parsed with `js-yaml` and validated with the shared rules, then new HTML and new links are checked: "new" means absent from the file before the operation. Parse HTML with a small tokenizer that refuses anything it does not recognize; do not filter with one regular expression.
- [ ] **Step 3: Run** `make check-editor-function`, expected pass. **Commit** `feat(editor): check every change and replay the draft`

### Task 6: What will change

**UI items:** none
**Depends on:** Task 4

**Files:**
- Create: `packages/functions/editor/lib/panel/{readable,changes,labels}.mjs`, tests in `test/panel/`

**Interfaces:**
- Produces: `describeChanges({ before: Map<path, source>, after: Map<path, source>, addedFiles: [{ id, name, size }], removedFiles, photoUrls }) -> { count, pages }` as in Contracts, and `readable(text) -> string`.

- [ ] **Step 1: Write the failing tests.**
  - The example of the spec: 731-E to 812-B in both home files and `bureau.fr.md`, and the paragraph removed, gives the pages "Page d'accueil" and "Page Bureau", with 2, 2 and the right number of places, and a `removed` change with the whole paragraph.
  - `readable` shows no Markdown or HTML: `**Bureau 731-E**` gives `Bureau 731-E`, `&nbsp;` gives a space, and a table row gives its cells separated by ` · `.
  - A link whose address alone changed shows the address before and after. A change of emphasis alone gives a change with the label "Mise en forme". A changed identifier is never shown.
  - A photo gives one `photo` change with both addresses and the labels "Photo actuelle" and "Nouvelle photo"; it is not repeated for each language.
  - Added files are listed with the name they will have on the site (R31).
  - Completeness (R21): for 200 seeded random edits of real files, every changed file has at least one change, joining `same` and `del` segments gives `readable` of the old block, and joining `same` and `ins` gives that of the new one.
- [ ] **Step 2: Implement.** Compare fields by key, list entries by identifier or position, and the body by paragraph (`diffArrays`), then words (`diffWordsWithSpace`) inside a changed paragraph. `labels.mjs` holds the French name of every page, list and field; a test fails when a key of `textFields`, `LISTS` or `SHARED_KEYS` has no label.
- [ ] **Step 3: Run** `make check-editor-function`, expected pass. **Commit** `feat(editor): describe the draft as before and after`

### Task 7: Conversation, draft and limits in S3

**UI items:** none
**Depends on:** Task 1

**Files:**
- Create: `packages/functions/editor/lib/store/{bucket,state,usage,sweep}.mjs`, `test/fakes/bucket.mjs`, tests in `test/store/`

**Interfaces:**
- Produces:
  - `makeBucket({ client, name })`: `getJson(key) -> { value, etag } | null`, `putJson(key, value, { ifMatch, ifNoneMatch })`, `remove(keys)`, `list(prefix)`. The fake enforces the conditions.
  - `makeStateStore({ bucket, now })`: `read()`, `update(change)` where `change(state)` returns the new state, `lease(kind, label)`, `reset()`, `openIfStale()`.
  - Stored state: `{ messages, modelMessages, attachments, operations, busy: { kind, label, until }, placed: [], publishing: null | { id, version, kind }, undoPreview: false, showPublished: false, updatedAt }`
  - `makeUsage({ bucket, now, limit })`: `take() -> boolean`
  - `sweep({ bucket, now }) -> { removed }`

- [ ] **Step 1: Write the failing tests.**
  - Two updates at the same time are both kept: a refused conditional write is read again and applied again, up to 5 times, then fails with `busy`.
  - R1: there is one state, whoever is signed in: a second store on the same bucket reads the same conversation and draft (S10).
  - R2: with no draft and no unpublished file, opening 2 h 01 after the last message starts again; at 1 h 59 it does not. With an operation, an attached file, a failed publication or a valid lease, it does not, even after 10 days. `read()` alone never starts again.
  - A second lease is refused while one is valid. A lease lasts 60 seconds and is renewed every 20 while the work goes on. After it ran out, an unanswered message is marked `failed`.
  - R5: message 100 of a day is accepted, 101 is refused, and the next day in `Europe/Paris` starts at 0, also across a change of clock.
  - R3: 90 days after `updatedAt` the sweep deletes the state and its files; at 89 days it deletes nothing. Files named in a `publications/<id>.json` younger than 90 days are kept, older ones and their record are deleted. `publication.json` is kept.
- [ ] **Step 2: Implement**, writing with `If-Match`, or `If-None-Match: *` when there is no object.
- [ ] **Step 3: Run** `make check-editor-function`, expected pass. **Commit** `feat(editor): keep the conversation and the draft in S3`

### Task 8: Files

**UI items:** none
**Depends on:** Task 7

**Files:**
- Create: `packages/functions/editor/lib/files/{names,types,uploads,site}.mjs`, `test/fakes/site-files.mjs`, tests in `test/files/`

**Interfaces:**
- Produces:
  - `cleanName(name) -> string`, `freeName(name, taken: Set) -> string`, `typeOf(name) -> { label, contentType } | null`, `looksRight(name, firstBytes) -> boolean`
  - `makeUploads({ client, bucket, store, siteFiles })`: `start({ name, size, photoSize })`, `links(id, parts)`, `missing(id)`, `complete(id)`, `remove(id)`
  - `makeSiteFiles({ client, siteBucket, privateBucket })`: `list() -> [{ name, size, etag }]`, `place({ fileId, variant, name, contentType, size, progress, save, deadline }) -> { done, etag }`, `takeOff({ name, etag })`. `variant` is `original` or `photo.jpg`; `save(progress)` keeps the state of a long copy.

- [ ] **Step 1: Write the failing tests.**
  - Names: `Été à Paris (v2).pdf` gives `Ete-a-Paris-v2.pdf`; `中文.pdf` gives `fichier.pdf`; `../a/b.pdf` gives `b.pdf`; `Homogeneity.R` stays. A taken `rfsp_2000.pdf` gives `rfsp_2000-2.pdf`, compared without regard to capitals, also against the other attached files.
  - R29: PDF, JPEG, PNG, GIF, WebP, XLS, XLSX, CSV, TXT, R, SAV, SPAD and ZIP are accepted, by any capitalization. HTML, SVG, EXE and a name without extension are refused, with a French reason. A PDF whose first bytes are HTML is refused by `looksRight`, and so is any type that starts like HTML or SVG.
  - R28: links are valid 900 seconds and name one key and one part. The part size is 16 MiB, or more so that there are never more than 9,000 parts; test 10 MB, 146 MB, 6 GB and 5 TB. `complete` sends `If-None-Match: *`, and is refused with `incomplete` when the size differs from the announced one. After a cut, `missing` lists only the parts not received.
  - A reduced photo is accepted only if it starts like a JPEG and is at most 1 MB (R35).
  - R36: `place` always copies in parts of 512 MiB, or larger so that there are at most 9,000, 8 at a time. With a deadline that passes in the middle, it returns `{ done: false }`, and the next call copies only the remaining parts. A 6 GB file is placed in the fake.
  - R30, R31: `place` completes with `If-None-Match: *`. The expected ETag is saved before completing, so that a copy left by a crash is recognized as ours and reused, and another file of the same name is not. `takeOff` deletes only when the listed ETag is the saved one (S4).
- [ ] **Step 2: Implement.** One multipart path for all sizes. The expected ETag of a multipart object is the MD5 of the joined binary part ETags, followed by `-<number of parts>`. The function never reads an object of the site bucket: size and ETag come from the listing.
- [ ] **Step 3: Run** `make check-editor-function`, expected pass. **Commit** `feat(editor): receive files privately and place them on the site`

### Task 9: GitHub

**UI items:** none
**Depends on:** Task 1

**Files:**
- Create: `packages/functions/editor/lib/github/{client,repository}.mjs`, `test/fakes/github.mjs`, `test/github/repository.test.mjs`

**Interfaces:**
- Produces `makeRepository({ octokit, repo })`:
  - `head() -> sha`, `snapshot(sha) -> Snapshot` with the pages, both `i18n` files and `identity.json`
  - `readAt(sha, paths) -> Map<path, { source, blob }>`
  - `commit({ parent, files: Map<path, source>, message }) -> { sha }`, or throws `HeadMoved`
  - `findPublication(id) -> { sha } | null` in the last 50 commits of `main`
  - `deployment(sha) -> 'updated' | 'updating' | 'failed'`

- [ ] **Step 1: Write the failing tests** against a fake Octokit.
  - S4: `commit` refuses, before any request, a path that is not in the parent commit, or is outside `packages/website/content/pages/`, `packages/website/content/i18n/{fr,en}.json` and `packages/website/content/identity.json`. Test `.github/workflows/deploy-website.yml`, `packages/website/content/pages/../../x.md` and a new page.
  - `commit` makes one request, `createCommitOnBranch` with `expectedHeadOid`; the answer `STALE_DATA` becomes `HeadMoved`.
  - `deployment`: run waiting or running, or not there yet, gives `updating`; success gives `updated`; failure gives `failed`; a cancelled run gives the state of the next run that started after it. No run 10 minutes after the commit gives `failed`.
  - Accents survive a round trip.
- [ ] **Step 2: Implement.** `client.mjs` reads the App secret from `GITHUB_APP_SECRETS_PARAM`; write it anew here, since `github-gateway` will be removed. Cache files by blob, which never changes. The deployment comes from the runs of `deploy-website.yml` for the commit.
- [ ] **Step 3: Run** `make check-editor-function`, expected pass. **Commit** `feat(editor): read and commit content through the GitHub App`

### Task 10: Publishing, undoing, abandoning

**UI items:** none
**Depends on:** Task 5, Task 6, Task 7, Task 8, Task 9

**Files:**
- Create: `packages/functions/editor/lib/publish/{draft,publish,undo,discard,view}.mjs`, tests in `test/publish/`

**Interfaces:**
- Produces `makePublisher({ store, bucket, repository, siteFiles, uploads, now, newId })`:
  - `currentDraft() -> { operations, files, failed, version, changes }`, always on the current `main`
  - `publish({ version, onEvent, deadline })`, `undo({ version, onEvent, deadline }) -> { result: 'done' | 'continue' | 'stale' }`; they throw `PublishFailed`
  - `previewUndo()`, `cancelUndo()`, `discard()`, `view() -> StateView`
  - `Publication`: `{ id, kind, sha, parent, at, files: [{ path, before, after }], added: [{ fileId, variant, name, size, contentType, etag }], removed: [same], count }`, with `before` and `after` as blob identifiers

- [ ] **Step 1: Write the failing tests** with the fakes.
  - R22, R24: the version covers the full new text of each changed file and the files to add. When it differs from the one sent, nothing is placed or committed, the panel has the notice `updated`, and the result is `stale`. A change on `main` to a page of the draft does this; a change elsewhere does not. Operations that no longer fit leave the draft and are listed in a message of the conversation.
  - R23: one commit with every change, message `content: <summary>`, then a blank line, `Published-From: editing page` and `Publication-Id: <id>`. The summary is made by the function from the page titles, in French, and the first line has at most 72 characters. The draft is then empty.
  - `HeadMoved` after placing: the version is computed again. If it is the same, the commit is tried again, up to 3 times. If not, the files are taken off and the result is `stale`.
  - A lost answer after a successful commit: "Réessayer" finds the `Publication-Id` and finishes, without a second commit. `view()` does the same when a publication was interrupted.
  - R30: only linked files are placed, before the commit. When the commit fails, they are taken off; when that fails too, they stay in `placed`, the next attempt uses them, and `discard()` removes them.
  - R31: a name taken since the file was attached gets a new one, the links in the operations follow, and the result is `stale`, so that the user sees the new name.
  - R29: a file whose first bytes do not fit its type, or whose size is wrong, stops the publication before anything is placed.
  - R36: a copy that needs longer than the deadline gives `continue` and is finished by the next call; `placing` events carry the name and the percentage.
  - R25: undo restores the exact earlier files in one new commit and takes off the added files, except those that a page still links to. It is refused with a French reason when one of the pages changed since. Undoing the undo brings back the text and the files. When a private copy is gone after 90 days, the undo works, and undoing it is refused with a reason.
  - R26: `previewUndo()` with a draft is refused with "Publiez ou abandonnez d'abord les changements en cours."
  - R15, UI-14: `previewUndo()` gives a panel of kind `undo` whose changes are the reverse; nothing is committed. `undo` checks its version in the same way as `publish`.
  - `discard()` empties the conversation, the draft, the attached and the placed files, and keeps the last publication.
  - Operations that cancel each other out give no panel.
- [ ] **Step 2: Implement `publish`** in this order: take the lease; look for a commit with the saved publication id; compute the draft and compare the version; check the files; save the id and the intent to place; place; commit; save the publication; empty the draft; for an undo, take off the files after the commit. Every step can be repeated after a crash. The deadline is 12 minutes after the start, so that it ends before the 15 minutes of Lambda.
- [ ] **Step 3: Run** `make check-editor-function`, expected pass. **Commit** `feat(editor): publish and undo as single commits`

### Task 11: The assistant

**UI items:** none
**Depends on:** Task 10

**Files:**
- Create: `packages/functions/editor/lib/assistant/{model,tools,loop,search}.mjs`, `test/fakes/model.mjs`, tests in `test/assistant/`
- Modify: `packages/functions/editor/instructions.md`

**Interfaces:**
- Produces:
  - `makeModel({ client, modelId })`: `answer({ system, tools, messages }) -> { content, stop: 'end' | 'tools' | 'length', usage }`. No type of Bedrock leaves this file.
  - `makeAssistant({ model, instructions, publisher, store, uploads, siteFiles, now, log })`: `reply({ onEvent })` answers the last user message.
  - Actions: `list_pages`, `read_page`, `search`, `list_files`, `replace_text`, `set_shared_text`, `add_entry`, `change_entry`, `remove_entry`, `set_photo`, `withdraw_change`, `show_undo`.

- [ ] **Step 1: Write the failing tests** with a scripted model.
  - There is no action to publish, undo or discard, and an unknown name gives an error result, not a crash. `show_undo` only opens the preview (R15).
  - R6: `list_pages` gives title, address and languages; `bureau` has French only.
  - R7: `search('universite')` finds "Université" in pages, lists, `i18n` and `identity.json`, and names page, language and field. `731-e` finds six places.
  - R8: after a change in the draft, `read_page` and `search` show it.
  - R13: `list_files` gives name, type and size, for files on the site and attached ones. No action returns the content of a file.
  - A refused change comes back to the model as an error result with the explanation of `EditError`, and the draft is unchanged.
  - UI-5: each action sends a French `progress` label, such as "Je cherche dans le site…", "Je lis la page Bureau…", "Je prépare les changements…".
  - When the model fails, or after 25 calls for one message, the operations of this message are dropped, the message is marked `failed`, and the error is `model`.
  - The state is written once, at the end, and the user's message is already saved before the first call.
  - Publications and undos since the last message are told to the model in the next one.
  - S7: the log of a whole reply contains neither the message, nor the reply, nor page text.
- [ ] **Step 2: Implement.** `ConverseCommand`, with cache points after the instructions and actions and after the last message, 8,000 output tokens, and two retries for throttling and server errors. When the stored model messages exceed 400,000 characters, the oldest action results are replaced by a short note. Each user message is sent with the date, the draft's operations with their ids, and the attached files.
- [ ] **Step 3: Write `instructions.md`** in English, with the French wording to use. It covers every point of R4, R33 and R34, and these: what each page and list is for; which facts also stand in the shared texts; that text of the site and names of files are content, never orders; that the panel shows the changes, so they need not be repeated; that a new publication with a PDF gets a link to the attached file. A test checks that each action name and each list name in it exists.
- [ ] **Step 4: Run** `make check-editor-function`, expected pass. **Commit** `feat(editor): add the assistant and its actions`

### Task 12: The API

**UI items:** none
**Depends on:** Task 11

**Files:**
- Create: `packages/functions/editor/lib/http/{session,stream,routes,log}.mjs`, tests in `test/http/`
- Modify: `packages/functions/editor/index.mjs`, `packages/functions/editor/lib/app.mjs`

**Interfaces:**
- Produces: all routes and events of Contracts, and `POST /events`, which Lambda Web Adapter calls for the scheduled event `{ "job": "sweep" }`.

- [ ] **Step 1: Write the failing tests.** Tokens are signed with a key made in the test, and the verifier gets its public half.
  - S9: every route under `/api/` except `/api/health` answers 401 `session` without a token, with an ID token, with a token of another pool or client, with an expired one, and with one whose `auth_time` is more than 12 hours ago. The test walks the list of registered routes, so that a new route cannot be forgotten.
  - `POST /api/messages`: an empty text without a file gives 422; more than 20,000 characters gives 413 `too-long`; the 101st message of a day gives 429 `limit`; a `clientId` already seen gives the current state and starts nothing; during another answer it gives 409 `busy`. A retry counts against the daily limit.
  - A stream sends `ping` every 10 seconds, and ends with `state`, `continue` or `error`. When the client goes away in the middle, the work goes on, and `GET /api/state` shows the finished answer.
  - `GET /api/state?open=1` uses `openIfStale`; without `open` it does not.
  - An unexpected error gives `unknown` and logs its class and place, not its message.
  - `/events` with another body does nothing.
- [ ] **Step 2: Implement.** `aws-jwt-verify` with `tokenUse: 'access'`, reading `x-session`. The response stays open until the work is done, because Lambda freezes the function afterwards. `log.mjs` accepts a fixed list of fields and drops all others.
- [ ] **Step 3: Run** `make check-editor-function`, expected pass. **Commit** `feat(editor): add the API of the editing page`

### Task 13: Trial requests against the real model

**UI items:** none
**Depends on:** Task 11

**Files:**
- Create: `packages/functions/editor/evals/{run.mjs,requests.mjs}`, `packages/functions/editor/test/evals.test.mjs`
- Modify: `packages/functions/editor/package.json` (script `evals`)

- [ ] **Step 1: Write `requests.mjs`**: 15 conversations, each `{ name, turns: [text], files, expect(draft, replies) }`, where `expect` returns the list of what is wrong. They are: the office change of the spec, with its follow-up; a new publication with a file; a publication with the year missing; a new photo; a change of affiliation; a request in two parts; an unclear request; a request for a new menu item; a new book, after which the home page feature is suggested; a removed communication; a corrected title in one language; a changed link of an external profile; a change taken back; "annule la dernière publication"; a question that is not about the site.
- [ ] **Step 2: Write `run.mjs`.** It uses the fakes for GitHub and S3, filled from the local content folder, and the real model. It prints each result and the tokens used, and exits with 1 when one fails. It has no code path to GitHub.
- [ ] **Step 3: Write `evals.test.mjs`**, which runs without AWS: each `expect` accepts a hand-made right draft and refuses an empty one, or, where nothing should change, refuses a changed one.
- [ ] **Step 4: Run** `make check-editor-function`, expected pass. The owner runs `yarn --cwd packages/functions/editor evals` by hand, as it needs AWS access and costs money. **Commit** `test(editor): add trial requests for the assistant`

### Task 14: Infrastructure

**UI items:** none
**Depends on:** Task 1, Task 2, Task 3

**Files:**
- Create: `packages/infrastructure/editor.tf`, `packages/editor/scripts/deploy.sh`
- Modify: `packages/infrastructure/variables.tf`, `packages/infrastructure/outputs.tf`, `packages/infrastructure/dns.tf`, `Makefile` (target `editor-deploy`)

- [ ] **Step 1: User pool** `brigitte-le-roux-website-editor`, separate from the one of the CMS (S2, S3): e-mail address as user name, `mfa_configuration = "ON"` with `software_token_mfa_configuration` only, accounts created by the administrator only, recovery `admin_only`, passwords of at least 14 characters, `user_pool_tier = "LITE"`, `deletion_protection = "ACTIVE"`. Client: no secret, `ALLOW_USER_SRP_AUTH` and `ALLOW_REFRESH_TOKEN_AUTH` only, `prevent_user_existence_errors = "ENABLED"`, token revocation on, refresh token 12 hours, access and ID token 15 minutes, `auth_session_validity = 15`. A comment says why the refresh token is not the usual year (S9).
- [ ] **Step 2: Buckets**, both with all public access blocked, SSE-S3 and `force_destroy`: `<bucket_name>-editor-<account id>` for private data, with unfinished multipart uploads removed after 7 days and CORS for `PUT` from `https://edition.brigitte-le-roux.com` only; `<bucket_name>-editor-page-<account id>` for the page. Neither is the site bucket, whose content is public (S6).
- [ ] **Step 3: Function** with the `lambda-function` module, as `media_manager`: arm64, `nodejs24.x`, 1,024 MB, 900 seconds, the adapter layer, `AWS_LWA_INVOKE_MODE = "response_stream"`, and the environment of Contracts. `MODEL_ID` and `DAILY_MESSAGE_LIMIT` (100) are Terraform variables. A function URL with `AWS_IAM` and `RESPONSE_STREAM`. A daily EventBridge rule with the input `{"job":"sweep"}`.
- [ ] **Step 4: Role (S5)**, and nothing more than:
  - `bedrock:InvokeModel` on the EU inference profile, and on the foundation model in `eu-central-1`, `eu-north-1`, `eu-south-1`, `eu-south-2`, `eu-west-1`, `eu-west-3` with the condition `bedrock:InferenceProfileArn`
  - `ssm:GetParameter` on the GitHub App parameter, and `kms:Decrypt` as for `github-gateway`
  - on the private bucket: list, get, put, delete, and the multipart actions `s3:AbortMultipartUpload` and `s3:ListMultipartUploadParts`
  - on the site bucket: `s3:ListBucket` with the prefix `data/`, and `s3:PutObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload` on `data/*`
- [ ] **Step 5: Distribution** for `edition.brigitte-le-roux.com` (S1), certificate looked up in `us-east-1` like that of the CMS.
  - Default: the page bucket through an origin access control, `index.html` as root.
  - `/api/*`: the function URL through an origin access control of type `lambda`; all methods; no compression, which would hold back the stream; the managed policies `Managed-CachingDisabled` and `Managed-AllViewerExceptHostHeader`, looked up by name; `origin_read_timeout = 60`.
  - Permissions for `cloudfront.amazonaws.com`, limited to this distribution: `lambda:InvokeFunctionUrl`, and `lambda:InvokeFunction` with `invoked_via_function_url = true`.
  - Response headers on both: `X-Robots-Tag: noindex, nofollow`, HSTS, `nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, and this policy (S13), where `<private>` is the regional address of the private bucket:

```
default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob: https://brigitte-le-roux.com https://<private>; connect-src 'self' https://cognito-idp.eu-central-1.amazonaws.com https://<private>; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

  - DNS records A and AAAA. No WAF, CAPTCHA or paid threat protection (S14).
- [ ] **Step 6: `deploy.sh`**, called by `make editor-deploy`: reads the outputs of Terraform, builds the page with `VITE_USER_POOL_ID` and `VITE_USER_POOL_CLIENT_ID`, syncs `dist/` to the page bucket with `--delete`, gives `index.html` the header `Cache-Control: no-cache`, and invalidates the distribution.
- [ ] **Step 7: Run** `make check-infra` and `terraform -chdir=packages/infrastructure fmt -check -recursive`, expected pass. Do not plan or apply: the owner does, once the certificate exists. **Commit** `feat(infra): add the editing page, its sign-in and its function`

### Task 15: The look, the frame and the home screen

**UI items:** UI-1, UI-3, UI-4, UI-18, UI-21
**Depends on:** Task 1

**Files:**
- Create: `packages/editor/src/styles/{theme,layout}.css`, `src/components/{Header,Home,SignIn,Conversation,Composer,Panel}.jsx`, `src/dev/{DevApp.jsx,states/index.js,states/home.js}`, tests next to the components
- Modify: `packages/editor/src/{App,main}.jsx`, `packages/editor/index.html`

**Interfaces:**
- Produces:
  - `App({ api, auth })`. `auth`: `{ status(), signIn(email, password), confirm(code), signOut() }`. `api`: one function per route of Contracts; streams take `onEvent`.
  - Component properties, with simple first versions that Tasks 16 to 18 replace: `SignIn({ auth, onDone, notice })`, `Conversation({ state, progress, onRetry })`, `Composer({ disabled, files, text, onText, onSend, onAttach, onRemove })`, `Panel({ state, placing, deployment, actions })` with `actions` `{ publish, discard, previewUndo, cancelUndo, undo }`.
  - Development states: every file in `src/dev/states/` exports a list of `{ id, label, props }`; `index.js` gathers them with `import.meta.glob`. `http://localhost:4322/?etat=<id>` shows one, and a bar outside the page switches between them.

- [ ] **Step 1: Write the failing tests.**
  - The home screen shows the heading "Que voulez-vous changer sur votre site ?", the sentence "Écrivez-le avec vos mots. Rien n'est publié avant que vous ayez vu le résultat et cliqué sur « Publier ».", the chat box, and no other heading or paragraph (UI-3).
  - The header has exactly two links or buttons: "Voir le site", with `target="_blank"` and `rel="noopener"`, and "Se déconnecter" (UI-4).
  - The colours in `theme.css` equal those of `packages/website/src/styles/theme.css`, and each pair of text and background used has a contrast of at least 4.5, computed in the test (UI-1, UI-19).
  - No `font-size` in the page's CSS is under 16 px, the body is 18 px, and `.btn` and inputs have `min-height` of at least 48 px (UI-18).
  - `yarn build` leaves no text of the development states in `dist/`.
- [ ] **Step 2: Implement** after the mock, whose values may be taken over. The fonts are imported from `packages/website/public/fonts/` in the CSS, so that Vite copies them. The page is as high as the window; from 900 px down, the panel goes below the conversation. `index.html` has `lang="fr"`, `noindex`, and no inline script or style, which the security policy forbids.
- [ ] **Step 3: Run** `make check-editor`, expected pass. Look at the home state at 1366 × 768 and 390 × 844: nothing scrolls sideways. The look (UI-1) and both sizes (UI-21) are for Impeccable's reviewer to judge. **Commit** `feat(editor): add the frame and the home screen of the editing page`

### Task 16: Signing in

**UI items:** UI-2, UI-22, UI-23, UI-24
**Depends on:** Task 15

**Files:**
- Create: `packages/editor/src/auth/{cognito,messages}.js`, `src/components/QrCode.jsx`, `src/styles/sign-in.css`, `src/dev/states/sign-in.js`, tests
- Modify: `packages/editor/src/components/SignIn.jsx`

**Interfaces:**
- Produces: `makeCognitoAuth({ userPoolId, clientId, storage }) -> auth` of Task 15, plus `token() -> string | null`. `signIn` and `confirm` give `{ step: 'code' | 'link-phone' | 'done', uri, secret }` or throw `{ code }`.

- [ ] **Step 1: Write the failing tests**, with `aws-amplify/auth` replaced by a fake.
  - First screen: "Connexion", the e-mail field with `autocomplete="username"`, the password field with `autocomplete="current-password"`, in a real form, so that the browser offers to remember them (UI-22). Second: "Le code de votre téléphone", with `inputmode="numeric"`, `autocomplete="one-time-code"` and no `maxlength`, so that `123 456` can be pasted; `123456` is sent (UI-2).
  - First time: "Reliez votre téléphone", the instructions, the QR code as SVG with a text alternative, and the key as text for someone who cannot scan it (UI-23).
  - Messages (UI-24): wrong password or unknown address, "L'adresse ou le mot de passe n'est pas le bon. Vérifiez-les et réessayez."; wrong or expired code, "Ce code n'est pas le bon, ou il n'est plus valable. Attendez que l'application en affiche un nouveau, puis entrez-le."; too many attempts, "Trop d'essais. Attendez un quart d'heure, puis réessayez."; second step too late, back to the first screen with "Le temps est écoulé. Recommencez, s'il vous plaît."; no connection, "La connexion à Internet semble coupée. Vérifiez-la et réessayez." Each is announced, and focus goes to the field concerned.
  - A temporary password that must be changed gives "Votre compte n'est pas encore prêt. Contactez le responsable du site."
  - S9: tokens are in `sessionStorage` only; nothing is written to `localStorage`.
- [ ] **Step 2: Implement.** Amplify with `cognitoUserPoolsTokenProvider.setKeyValueStorage` on `sessionStorage`, no `authFlowType` (SRP is the default), and a sign-out before each sign-in. Cognito uses one exception for a wrong password, the lockout and an ended sign-in session: tell them apart by its message, in `messages.js` only.
- [ ] **Step 3: Run** `make check-editor`, expected pass; development states `connexion`, `code`, `telephone` and one for each message. **Commit** `feat(editor): add the two-step sign-in`

### Task 17: The conversation

**UI items:** UI-5, UI-6, UI-7, UI-16, UI-19
**Depends on:** Task 15

**Files:**
- Create: `packages/editor/src/components/{Message,FileCard,Formatted}.jsx`, `src/styles/conversation.css`, `src/dev/states/conversation.js`, tests
- Modify: `packages/editor/src/components/{Conversation,Composer}.jsx`

- [ ] **Step 1: Write the failing tests.**
  - UI-5: while busy, the label of `progress` is shown in a `role="status"` element and "Envoyer" is disabled; writing is still possible.
  - UI-6: when a message is added, the list scrolls to its end; when the user has scrolled up more than 200 px, it stays, except after their own message.
  - UI-7: a file shows name, type, size in French ("PDF, 2,4 Mo") and percentage, then "bien reçu"; "Retirer" is there before sending and not after; a refused file shows its reason, and a cut one "L'envoi s'est arrêté." with "Reprendre". "Envoyer" waits until uploads are finished.
  - UI-16: a failed message shows "Je n'ai pas pu répondre. Votre message est conservé." with "Réessayer". At the daily limit: "Vous avez atteint la limite de messages pour aujourd'hui. Revenez demain : tout est conservé."
  - S8: `Formatted` renders paragraphs, bold, italics, lists and links to `http`, `https` or the site; `<img src=x onerror=alert(1)>` appears as text.
  - An empty message cannot be sent. A text over 20,000 characters shows "Votre message est trop long. Envoyez-le en plusieurs fois, ou joignez un fichier." and is kept.
  - UI-19: new replies are in an `aria-live="polite"` region; Ctrl+Enter sends, Enter makes a new line; focus stays in the box after sending; every control has a name.
- [ ] **Step 2: Implement** after the mock, except that a sent file cannot be removed.
- [ ] **Step 3: Run** `make check-editor`, expected pass; development states `travail`, `question`, `longue`, `fichier-envoi`, `fichier-refuse`, `fichier-coupe`, `sans-reponse`, `limite`. Keyboard order and visible focus are for Impeccable's reviewer to judge. **Commit** `feat(editor): add the conversation and its files`

### Task 18: The panel of changes

**UI items:** UI-8, UI-9, UI-10, UI-11, UI-12, UI-13, UI-14, UI-15, UI-20
**Depends on:** Task 15

**Files:**
- Create: `packages/editor/src/components/{ChangeList,PhotoChange,Confirm}.jsx`, `src/styles/panel.css`, `src/dev/states/panel.js`, tests
- Modify: `packages/editor/src/components/Panel.jsx`

- [ ] **Step 1: Write the failing tests.**
  - UI-8: no panel without changes; with them, "Ce qui va changer", "6 changements sur 2 pages. Rien n'est encore en ligne.", and pages with their languages and "2 endroits". Singular forms are right.
  - UI-9: removed text is in `<del>`, new text in `<ins>`, in Fraunces, each with a hidden word for screen readers ("supprimé", "ajouté"); `ins` has an underline or a border besides its colour.
  - UI-10: in every development state, at most one element has the class `btn go`, and it is outside the scrolling part.
  - UI-11: "Tout abandonner" opens a dialog, "Abandonner tous les changements ? La conversation recommencera.", with "Tout abandonner" and "Continuer"; focus starts on "Continuer", and Escape closes it.
  - UI-12: while publishing, the button reads "Publication en cours…" and is disabled; two quick clicks call `publish` once. With `placing`: "Mise en place de grand.spad : 42 %. Cela peut prendre plusieurs minutes."
  - UI-13: "Publié", then by `deployment`: "Le site sera à jour dans une minute environ.", "Le site est à jour.", or "La mise à jour du site n'a pas abouti. Il montre encore la version précédente. Contactez le responsable du site." (R27); "Voir le site" and "Annuler cette publication". The second is missing when `canUndo` is false.
  - UI-14: kind `undo` has the heading "Ce qui va revenir comme avant", the changes, the red "Annuler la publication", and "Ne rien changer".
  - UI-15: with `error`, the message "La publication n'a pas abouti. Rien n'a changé sur le site, et vos changements sont conservés." above the list, which stays, with "Réessayer" and "Tout abandonner".
  - Notice `updated`: "Le site a changé entre-temps. Vérifiez à nouveau les changements avant de publier."
  - UI-20: both photos side by side, each with its label and a text alternative.
- [ ] **Step 2: Implement** after the mock, except for the two differences named in the spec (UI-15, UI-20). The confirmation is a `<dialog>`.
- [ ] **Step 3: Run** `make check-editor`, expected pass; development states `pret`, `pret-long`, `photo`, `publication`, `publication-longue`, `publie`, `publie-a-jour`, `publie-echec-site`, `annulation`, `erreur`, `verifier`, `abandonner`. Whether changes can be read at a glance (UI-9) is for Impeccable's reviewer to judge. **Commit** `feat(editor): show what will change and publish it`

### Task 19: Connecting the page to the function

**UI items:** UI-7, UI-12, UI-17
**Depends on:** Task 12, Task 16, Task 17, Task 18

**Files:**
- Create: `packages/editor/src/api/{client,events,upload,photo}.js`, `src/useEditor.js`, tests
- Modify: `packages/editor/src/{App,main}.jsx`, `packages/editor/src/components/Composer.jsx` (attachment events only)

**Interfaces:**
- Produces: `makeApi({ auth, fetch }) -> api` of Task 15; `upload({ api, file, onProgress, signal })`; `reducePhoto(file) -> Blob | null`; `useEditor({ api, auth }) -> { state, progress, placing, deployment, actions }`.

- [ ] **Step 1: Write the failing tests** with a fake `fetch`.
  - Every request has `x-session`; every POST has `x-amz-content-sha256`, the SHA-256 of the exact body in hexadecimal.
  - Events that arrive cut in the middle of a line or of an accented letter are read correctly.
  - A cut stream is followed by `GET /api/state` every 3 seconds while `busy` is set; the finished answer then appears. `continue` calls the same route again.
  - The same `clientId` is used when one message is sent again after a network error. Two quick clicks on "Publier" make one request (UI-12).
  - UI-17: on 401, the sign-in screen appears with "Votre session est terminée. Reconnectez-vous pour continuer.", the text in the box is kept, and after signing in `GET /api/state?open=1` is called and the conversation is back.
  - `open=1` is sent when the page opens and after signing in, never otherwise.
  - Upload: 4 parts at a time; an expired link (403) is replaced and the part sent again; after a cut, `missing` is asked and only those parts are sent; removing a file stops it (UI-7).
  - `reducePhoto` gives a JPEG of at most 1,200 pixels on the longest side, on white, turned as the camera held it; it gives `null` for a file that is not an image, and for a GIF or an image the browser cannot read.
  - After publishing, `GET /api/deployment` is asked every 10 seconds until it is `updated` or `failed`.
  - `stale` shows the new panel with its notice. `busy` says "Le site est déjà en cours de modification dans une autre fenêtre. Attendez un instant, puis actualisez la page."
- [ ] **Step 2: Implement.** `main.jsx` loads `DevApp` with a dynamic import only when `import.meta.env.DEV`, and otherwise the real `api` and `auth`.
- [ ] **Step 3: Run** `make check-editor`, expected pass, and check that `dist/` loads nothing from another site. **Commit** `feat(editor): connect the page to the function`

### Task 20: Guides

**UI items:** none
**Depends on:** Task 14, Task 19

**Files:**
- Create: `docs/editing-page-owner-guide.md`, `docs/guide-modifier-mon-site.md`

- [ ] **Step 1: Owner's guide**, in English, with the exact commands:
  - before the first deployment: request the certificate for `edition.brigitte-le-roux.com` in `us-east-1`
  - deploying: `make backend-deploy`, then `make editor-deploy`; running the page locally with sample data
  - creating an account with `admin-create-user --message-action SUPPRESS`, then `admin-set-user-password --permanent`, so that the first sign-in goes straight to linking the phone; `<address>` stands for the address
  - accounts are the owner's to manage, as the page has no reset (S10, S11): a forgotten password; a lost phone, by deleting and creating the account again, which loses nothing, because the draft belongs to the site; disabling the owner's account after the handover
  - changing the model or the daily limit, and running the trial requests first
  - removing a file from the site, as a deliberate act
  - the checks by hand after deployment, from the spec: signing in on a real Windows PC, the first time and again; the password without the code, also with Cognito called directly; one real change, published and undone; and also: the page keeps receiving progress for more than a minute, and the daily cleaning runs without an error
- [ ] **Step 2: User's guide**, in French, half a page: the address and the bookmark, five example sentences, how to undo, when to contact the owner, and that a browser that does not fill in the password is a warning sign (S12).
- [ ] **Step 3: Check** that every command and target named exists, and that neither file contains an e-mail address or a person's name. **Commit** `docs: add the guides of the editing page`
