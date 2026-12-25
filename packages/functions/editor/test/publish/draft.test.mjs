import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CV, deleteFile, linkTo, onSite, replaceFile, setup } from '../helpers/publisher.mjs'

const SITE = 'https://site.example'

const siteWith = (...files) => setup({ site: files, siteOrigin: SITE })
const changesOfFiles = (draft) => draft.changes.pages.find(({ id }) => id === 'files').locales[0].changes

test('a replacement alone is a change to publish', async () => {
  const t = siteWith(onSite('paper.pdf', { size: 900 }))
  await t.attach({ name: 'paper-2.pdf', given: 'paper.pdf' })
  await t.addOperations(replaceFile('paper.pdf'))
  const draft = await t.publisher.currentDraft()
  assert.equal(draft.changes.count, 1)
  assert.equal(draft.changes.pageCount, 0)
  assert.equal(draft.files.size, 0)
  assert.deepEqual(draft.added, [])
  assert.deepEqual(draft.remove, [])
  assert.deepEqual(draft.replace, [{
    name: 'paper.pdf',
    fileId: 'f1',
    variant: 'original',
    size: 16,
    contentType: 'application/pdf',
    ready: true,
    current: { etag: 'old', size: 900 },
  }])
  const panel = (await t.publisher.view()).panel
  assert.deepEqual([panel.kind, panel.count, panel.pageCount], ['draft', 1, 0])
})

test('a deletion alone is a change to publish', async () => {
  const t = siteWith(onSite('unused.pdf', { size: 900 }))
  await t.addOperations(deleteFile('unused.pdf'))
  const draft = await t.publisher.currentDraft()
  assert.deepEqual(draft.remove, [{ name: 'unused.pdf', etag: 'old', size: 900 }])
  assert.equal(draft.changes.count, 1)
})

test('a replaced file is described with the pages of the draft, those it adds included', async () => {
  const t = siteWith(onSite('paper.pdf'))
  await t.attach({ name: 'paper-2.pdf', given: 'paper.pdf' })
  await t.addOperations(replaceFile('paper.pdf'))
  assert.equal(changesOfFiles(await t.publisher.currentDraft())[0].facts[1], "Il n'est utilisé sur aucune page.")
  await t.addOperations(linkTo('op1', 'paper.pdf'))
  assert.equal(changesOfFiles(await t.publisher.currentDraft())[0].facts[1], "Page qui l'utilise : Page d'accueil.")
})

test('another version of the file on the site changes the version of the draft', async () => {
  for (const operation of [replaceFile('paper.pdf'), deleteFile('paper.pdf')]) {
    const t = siteWith(onSite('paper.pdf'))
    await t.attach({ name: 'paper-2.pdf', given: 'paper.pdf' })
    await t.addOperations(operation)
    const { version } = await t.publisher.currentDraft()
    t.siteFiles.files.set('paper.pdf', onSite('paper.pdf', { size: 1000, etag: 'newer' }))
    assert.notEqual((await t.publisher.currentDraft()).version, version, operation.action)
  }
})

test('a replaced picture is shown from the site and from the private copy, whatever its size', async () => {
  const t = siteWith(onSite('nuage.png', { size: 380_000 }))
  await t.attach({ name: 'nuage-2.png', given: 'nuage.png', size: 11 * 1024 * 1024, type: 'PNG' })
  await t.addOperations(replaceFile('nuage.png'))
  const [change] = changesOfFiles(await t.publisher.currentDraft())
  assert.equal(change.photo.before.url, 'https://site.example/data/nuage.png')
  assert.equal(change.photo.after.url, 'https://private/files/f1/original?signed')
})

test('a picture that has not arrived yet is not shown', async () => {
  const t = siteWith(onSite('nuage.png'))
  await t.attach({ name: 'nuage-2.png', given: 'nuage.png', status: 'uploading', type: 'PNG' })
  await t.addOperations(replaceFile('nuage.png'))
  assert.equal(changesOfFiles(await t.publisher.currentDraft())[0].photo, null)
})

test('a replaced home photo is the reduced one', async () => {
  const t = siteWith(onSite('photoweb.jpg'))
  await t.attach({ name: 'photoweb-2.jpg', given: 'photoweb.jpg', size: 5_000_000, photoSize: 40_000, type: 'JPEG' })
  await t.addOperations(replaceFile('photoweb.jpg'))
  const draft = await t.publisher.currentDraft()
  const [item] = draft.replace
  assert.deepEqual([item.variant, item.contentType, item.size], ['photo.jpg', 'image/jpeg', 40_000])
  assert.equal(changesOfFiles(draft)[0].photo.after.url, 'https://private/files/f1/photo.jpg?signed')
})

test('a replacement made the home photo is shown from its private copy, not from the site', async () => {
  const t = siteWith(onSite('portrait.jpg'))
  await t.attach({ name: 'portrait-2.jpg', given: 'portrait.jpg', photoSize: 40_000, type: 'JPEG' })
  await t.addOperations(replaceFile('portrait.jpg'), { id: 'p', action: 'set_photo', args: { fileId: 'f1' }, summary: 'Photo' })
  const draft = await t.publisher.currentDraft()
  assert.deepEqual(draft.added, [])
  assert.equal(draft.replace[0].variant, 'photo.jpg')
  const home = draft.changes.pages.find(({ id }) => id === 'home')
  const photo = home.locales.flatMap(({ changes }) => changes).find(({ kind }) => kind === 'photo')
  assert.equal(photo.photo.after.url, 'https://private/files/f1/photo.jpg?signed')
})

test('a file that is linked again on main is no longer deleted, and the user is told', async () => {
  const t = siteWith(onSite('unused.pdf'))
  await t.addOperations(deleteFile('unused.pdf'))
  assert.equal((await t.publisher.currentDraft()).remove.length, 1)
  const linked = `${await t.source(CV)}\n[rapport](/data/unused.pdf)\n`
  await t.repository.commit({ parent: await t.repository.head(), files: new Map([[CV, linked]]), message: 'content: link' })
  const draft = await t.publisher.currentDraft()
  assert.deepEqual(draft.remove, [])
  assert.match((await t.store.read()).messages.at(-1).text, /Supprimer unused\.pdf/)
})
