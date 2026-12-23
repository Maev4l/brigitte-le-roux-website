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

test('the preview of an undone publication is of kind restore', async () => {
  const t = await published()
  await undoNow(t)
  assert.equal((await t.publisher.previewUndo()).panel.kind, 'restore')
  assert.equal((await undoNow(t)).result, 'done')
  assert.equal((await t.bucket.getJson('publication.json')).value.kind, 'restore')
  assert.match(t.octokit.commits.at(-1).message, /^content: rétablissement de la dernière publication/)
})

test('a refused restore says rétablie, a refused undo says annulée', async () => {
  const gone = await published()
  await undoNow(gone)
  gone.uploads.copies.clear()
  await refused(
    gone.publisher.previewUndo(),
    /^Cette publication ne peut plus être rétablie : la copie du fichier « rapport\.pdf » n'est plus conservée\.$/,
  )

  const changed = await published()
  changed.octokit.addCommit({ [HOME]: `${await changed.source(HOME)}\nAjout.\n` })
  await refused(changed.publisher.previewUndo(), /^Cette publication ne peut plus être annulée : /)

  const changedAfterUndo = await published()
  await undoNow(changedAfterUndo)
  changedAfterUndo.octokit.addCommit({ [HOME]: `${await changedAfterUndo.source(HOME)}\nAjout.\n` })
  await refused(changedAfterUndo.publisher.previewUndo(), /^Cette publication ne peut plus être rétablie : les mêmes pages/)
})

test('a name taken on the site refuses a restore with its own word', async () => {
  const t = await published()
  await undoNow(t)
  t.siteFiles.files.set('rapport.pdf', { name: 'rapport.pdf', size: 1, etag: 'other' })
  await refused(t.publisher.previewUndo(), /^Cette publication ne peut plus être rétablie : un fichier « rapport\.pdf » existe/)
})

test('a name taken while a restore places its file says rétablie', async () => {
  const t = await published()
  await undoNow(t)
  const { version } = await t.publisher.previewUndo()
  const place = t.siteFiles.place
  t.siteFiles.place = async (args) => {
    t.siteFiles.files.set('rapport.pdf', { name: 'rapport.pdf', size: 1, etag: 'other' })
    return place(args)
  }
  await refused(t.publisher.undo({ version, onEvent: t.onEvent }), /ne peut plus être rétablie : un fichier/)
})

test('while it runs, an undo and a restore are told apart, also on another computer', async () => {
  const t = await published()
  const labels = []
  const commit = t.repository.commit
  t.repository.commit = async (args) => {
    labels.push((await t.publisher.view()).busy.label)
    return commit(args)
  }
  await undoNow(t)
  await undoNow(t)
  assert.deepEqual(labels, ['Annulation en cours…', 'Rétablissement en cours…'])
})

test('a restore with nothing left to do says so', async () => {
  const t = await published()
  await undoNow(t)
  // Only a record that changes nothing can lead there.
  const { value } = await t.bucket.getJson('publication.json')
  await t.bucket.putJson('publication.json', { ...value, files: [], added: [], removed: [] })
  const { version } = await t.publisher.previewUndo()
  await refused(t.publisher.undo({ version, onEvent: t.onEvent }), /^Il n'y a rien à rétablir\.$/)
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

const changesOf = (view) => view.panel.pages.flatMap((page) => page.locales.flatMap((locale) => locale.changes))

test('restoring a publication shows its photo from the private copy', async () => {
  const t = setup()
  await t.addOperations({ id: 'ph', action: 'set_photo', args: { fileId: 'f1' }, summary: 'Photo' })
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0])
  await t.attach({ name: 'portrait.jpg', type: 'JPEG', bytes: jpeg, photoSize: jpeg.length })
  t.uploads.put('f1', 'photo.jpg', jpeg, jpeg.length)
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal((await undoNow(t)).result, 'done')

  const changes = changesOf(await t.publisher.previewUndo())
  const { photo } = changes.find(({ kind }) => kind === 'photo')
  assert.equal(photo.after.url, 'https://private/files/f1/photo.jpg?signed')
  assert.equal(photo.after.file, 'portrait.jpg (Image, 4\u202fo)')
  assert.ok(!changes.some(({ kind }) => kind === 'file'))
})

test('an undo gives no picture preview', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'nuage.png'))
  await t.attach({ name: 'nuage.png', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]) })
  assert.equal((await t.publishNow()).result, 'done')
  for (const kind of ['undo', 'restore']) {
    const view = await t.publisher.previewUndo()
    assert.equal(view.panel.kind, kind)
    assert.ok(changesOf(view).some((change) => change.kind === 'file'))
    assert.ok(changesOf(view).every((change) => !('picture' in change)))
    assert.equal((await undoNow(t)).result, 'done')
  }
})
