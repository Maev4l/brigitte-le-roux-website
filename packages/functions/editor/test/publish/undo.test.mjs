import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CV, HOME, PDF, linkTo, replace, setup } from '../helpers/publisher.mjs'

const refused = (promise, pattern) =>
  assert.rejects(promise, (error) => error.code === 'refused' && pattern.test(error.reason))

const published = async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  assert.equal((await t.publishNow()).result, 'done')
  return t
}

const undoNow = async (t) => {
  const { version } = await t.publisher.previewUndo()
  return t.publisher.undo({ version, onEvent: t.onEvent })
}

test('R25: undo restores the exact earlier files in one commit and takes off the added files', async () => {
  const t = await published()
  const earlier = t.original.files.get(HOME).source
  assert.equal((await undoNow(t)).result, 'done')
  assert.equal(t.octokit.commits.length, 3)
  assert.equal(await t.source(HOME), earlier)
  assert.equal(t.siteFiles.files.has('rapport.pdf'), false)
  const last = (await t.bucket.getJson('publication.json')).value
  assert.equal(last.kind, 'undo')
  assert.deepEqual(last.removed.map(({ name }) => name), ['rapport.pdf'])
  assert.match(t.octokit.commits.at(-1).message, /Publication-Id: /)
})

test('R25: undoing the undo brings back the text and the files', async () => {
  const t = await published()
  const text = await t.source(HOME)
  await undoNow(t)
  assert.equal((await undoNow(t)).result, 'done')
  assert.equal(await t.source(HOME), text)
  assert.equal(t.siteFiles.files.has('rapport.pdf'), true)
  assert.equal(t.octokit.commits.length, 4)
})

test('R25: a file that a page still links to stays on the site', async () => {
  const t = await published()
  t.octokit.addCommit({ [CV]: `${await t.source(CV)}\n[rapport](/data/rapport.pdf)\n` })
  await undoNow(t)
  assert.equal(t.siteFiles.files.has('rapport.pdf'), true)
  assert.deepEqual((await t.bucket.getJson('publication.json')).value.removed, [])
})

test('R25: it is refused with a reason when one of the pages changed since', async () => {
  const t = await published()
  t.octokit.addCommit({ [HOME]: `${await t.source(HOME)}\nAjout.\n` })
  await refused(t.publisher.previewUndo(), /modifi/)
  assert.equal((await t.publisher.view()).panel.publication.canUndo, false)
})

test('R25: a change to other pages does not prevent it', async () => {
  const t = await published()
  t.octokit.addCommit({ [CV]: `${await t.source(CV)}\nAjout ailleurs.\n` })
  assert.equal((await undoNow(t)).result, 'done')
})

test('R25: when a private copy is gone, the undo works and undoing it is refused with a reason', async () => {
  const t = await published()
  t.uploads.copies.clear()
  assert.equal((await undoNow(t)).result, 'done')
  assert.equal(t.siteFiles.files.has('rapport.pdf'), false)
  await refused(t.publisher.previewUndo(), /conserv/)
})

test('R26: previewUndo with a draft is refused', async () => {
  const t = await published()
  await t.addOperations(replace('b', 'Bureau 12'))
  await refused(t.publisher.previewUndo(), /^Publiez ou abandonnez d'abord les changements en cours\.$/)
})

test('R15, UI-14: the preview is a panel of kind undo with the reverse changes, and nothing is committed', async () => {
  const t = await published()
  const view = await t.publisher.previewUndo()
  assert.equal(view.panel.kind, 'undo')
  assert.ok(view.panel.count >= 2)
  const texts = view.panel.pages.flatMap((page) => page.locales.flatMap((locale) => locale.changes))
  assert.ok(texts.some((change) => change.kind === 'file' && change.segments.some((s) => s.op === 'del' && /rapport\.pdf/.test(s.text))))
  assert.equal(t.octokit.commits.length, 2)
  const back = await t.publisher.cancelUndo()
  assert.equal(back.panel.kind, 'published')
  assert.equal(back.panel.publication.canUndo, true)
})

test('undo checks its version in the same way as publish', async () => {
  const t = await published()
  await t.publisher.previewUndo()
  assert.equal((await t.publisher.undo({ version: 'old' })).result, 'stale')
  assert.equal(t.octokit.commits.length, 2)
  assert.equal(t.siteFiles.files.has('rapport.pdf'), true)
})

test('undo is refused when there is nothing to undo', async () => {
  const t = setup()
  await refused(t.publisher.previewUndo(), /aucune publication/)
})

test('discard empties the draft, the attached and the placed files and keeps the last publication', async () => {
  const t = await published()
  await t.addOperations(replace('b', 'Bureau 12'))
  await t.attach({ id: 'f2', name: 'autre.pdf', bytes: PDF })
  await t.publisher.discard()
  const state = await t.store.read()
  assert.deepEqual([state.operations, state.attachments, state.messages], [[], [], []])
  assert.deepEqual(t.uploads.removed, ['f2'])
  assert.equal(t.uploads.copies.has('f1/original'), true)
  assert.equal((await t.bucket.getJson('publication.json')).value.kind, 'publish')
})
