import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HeadMoved } from '../../lib/github/repository.mjs'
import { summaryOf } from '../../lib/publish/shared.mjs'
import { CV, HOME, PDF, crashAfterCommit, linkTo, replace, setup } from '../helpers/publisher.mjs'

const rejects = (promise, code) => assert.rejects(promise, (error) => error.code === code)

test('R22: a version that is not the one of the draft places and commits nothing, and shows the notice', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  const { result } = await t.publisher.publish({ version: 'old' })
  assert.equal(result, 'stale')
  assert.equal(t.octokit.commits.length, 1)
  assert.equal(t.siteFiles.placed.length, 0)
  const view = await t.publisher.view()
  assert.equal(view.panel.notice, 'updated')
  assert.equal(view.panel.kind, 'draft')
  assert.equal((await t.publisher.publish({ version: view.version })).result, 'done')
})

test('R24: a change to a page of the draft on main makes the version differ, a change elsewhere does not', async () => {
  const t = setup()
  await t.addOperations(replace('a', 'Bureau 12'))
  const { version } = await t.publisher.currentDraft()

  t.octokit.addCommit({ [CV]: `${await t.source(CV)}\nAjout ailleurs.\n` })
  assert.equal((await t.publisher.currentDraft()).version, version)

  t.octokit.addCommit({ [HOME]: (await t.source(HOME)).replace('Bureau 731-E', 'Bureau 731-E ') })
  const moved = await t.publisher.currentDraft()
  assert.notEqual(moved.version, version)
  assert.deepEqual(moved.failed, [])
  assert.equal((await t.publisher.publish({ version })).result, 'stale')
  assert.equal(t.octokit.commits.length, 3)
})

test('R24: operations that no longer fit leave the draft and are listed in the conversation', async () => {
  const t = setup()
  await t.addOperations(replace('a', 'Bureau 12'), replace('b', 'Recherche libre', 'Analyse géométrique des données · Recherche'))
  t.octokit.addCommit({ [HOME]: (await t.source(HOME)).replace('Bureau 731-E', 'Bureau 8') })
  const draft = await t.publisher.currentDraft()
  assert.deepEqual(draft.failed.map(({ id }) => id), ['a'])
  const state = await t.store.read()
  assert.deepEqual(state.operations.map(({ id }) => id), ['b'])
  const message = state.messages.at(-1)
  assert.equal(message.from, 'assistant')
  assert.match(message.text, /Texte a/)
})

test('R23: one commit with every change, the message and the markers, then the draft is empty', async () => {
  const t = setup()
  await t.addOperations(replace('a', 'Bureau 12'))
  const { result } = await t.publishNow()
  assert.equal(result, 'done')
  assert.equal(t.octokit.commits.length, 2)
  const [headline, blank, from, id] = t.octokit.commits.at(-1).message.split('\n')
  assert.match(headline, /^content: .+/)
  assert.ok(headline.length <= 72)
  assert.equal(blank, '')
  assert.equal(from, 'Published-From: editing page')
  assert.equal(id, `Publication-Id: ${(await t.publisher.lastPublication()).id}`)
  assert.match(await t.source(HOME), /Bureau 12/)
  assert.equal((await t.publisher.currentDraft()).files.size, 0)
  assert.deepEqual((await t.store.read()).operations, [])
})

test('the summary stays within 72 characters when many pages change', async () => {
  const t = setup()
  await t.addOperations(
    replace('a', 'Bureau 12'),
    { id: 'b', action: 'set_shared', args: { key: 'site.keywords', values: { all: 'x' } }, summary: 's' },
  )
  await t.publishNow()
  assert.ok(t.octokit.commits.at(-1).message.split('\n')[0].length <= 72)
})

test('operations that cancel each other out give no panel', async () => {
  const t = setup()
  await t.addOperations(replace('a', 'Bureau 999-Z'), replace('b', 'Bureau 731-E', 'Bureau 999-Z'))
  const view = await t.publisher.view()
  assert.equal(view.panel, null)
  assert.equal((await t.publisher.currentDraft()).files.size, 0)
})

test('HeadMoved after placing: the same version tries the commit again', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  t.octokit.failNextCommitWithStale()
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(t.octokit.calls.filter((c) => c === 'createCommitOnBranch').length, 2)
  assert.equal(t.octokit.commits.length, 2)
})

test('HeadMoved after placing, with the draft changed: files are taken off and the result is stale', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  const place = t.siteFiles.place
  t.siteFiles.place = async (args) => {
    const done = await place(args)
    t.octokit.addCommit({ [HOME]: (await t.source(HOME)).replace('Bureau 731-E', 'Bureau 731-E ') })
    return done
  }
  assert.equal((await t.publishNow()).result, 'stale')
  assert.equal(t.siteFiles.files.has('rapport.pdf'), false)
  assert.equal((await t.store.read()).placed.length, 0)
  assert.equal(t.octokit.commits.length, 2)
})

test('a lost answer after a successful commit: Réessayer finishes without a second commit', async () => {
  const t = setup()
  await t.addOperations(replace('a', 'Bureau 12'))
  const { version } = await t.publisher.currentDraft()
  crashAfterCommit(t)
  await assert.rejects(t.publisher.publish({ version }), /died/)
  assert.equal(t.octokit.commits.length, 2)
  assert.equal((await t.publisher.publish({ version })).result, 'done')
  assert.equal(t.octokit.commits.length, 2)
  assert.deepEqual((await t.store.read()).operations, [])
})

test('view finishes an interrupted publication that reached main', async () => {
  const t = setup()
  await t.addOperations(replace('a', 'Bureau 12'))
  const { version } = await t.publisher.currentDraft()
  crashAfterCommit(t)
  await assert.rejects(t.publisher.publish({ version }))
  const view = await t.publisher.view()
  assert.equal(view.panel.kind, 'published')
  assert.equal(t.octokit.commits.length, 2)
  assert.equal((await t.store.read()).publishing, null)
})

test('an answer lost between the commit and its reply does not take the files off', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  const commit = t.repository.commit
  t.repository.commit = async (args) => {
    await commit(args)
    throw new Error('timeout')
  }
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(t.octokit.commits.length, 2)
  assert.equal(t.siteFiles.files.has('rapport.pdf'), true)
  assert.deepEqual(t.siteFiles.removed, [])
})

test('R30: only linked files are placed, before the commit', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  await t.attach({ id: 'f2', name: 'autre.pdf' })
  const commit = t.repository.commit
  t.repository.commit = async (args) => {
    assert.equal(t.siteFiles.files.has('rapport.pdf'), true)
    return commit(args)
  }
  await t.publishNow()
  assert.deepEqual(t.siteFiles.placed.map(({ name }) => name), ['rapport.pdf'])
  assert.deepEqual((await t.store.read()).attachments.map(({ id }) => id), ['f2'])
})

test('R30: when the commit fails, the files are taken off and the changes stay', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  t.repository.commit = async () => {
    throw new Error('boom')
  }
  await rejects(t.publishNow(), 'publish')
  assert.equal(t.siteFiles.files.has('rapport.pdf'), false)
  const view = await t.publisher.view()
  assert.equal(view.panel.kind, 'draft')
  assert.equal(view.panel.error, 'failed')
})

test('R30: when taking them off fails too, the next attempt uses them and discard removes them', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  const commit = t.repository.commit
  const takeOff = t.siteFiles.takeOff
  t.repository.commit = async () => {
    throw new Error('boom')
  }
  t.siteFiles.takeOff = async () => {
    throw new Error('cannot')
  }
  await rejects(t.publishNow(), 'publish')
  assert.equal((await t.store.read()).placed.length, 1)

  t.siteFiles.takeOff = takeOff
  t.repository.commit = commit
  const place = t.siteFiles.place
  let placings = 0
  t.siteFiles.place = async (args) => {
    placings += 1
    return place(args)
  }
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(placings, 0)
  assert.equal(t.siteFiles.files.has('rapport.pdf'), true)

  const other = setup()
  await other.addOperations(linkTo('a', 'rapport.pdf'))
  await other.attach()
  const failCommit = async () => {
    throw new Error('boom')
  }
  other.repository.commit = failCommit
  const failing = other.siteFiles.takeOff
  other.siteFiles.takeOff = async () => {
    throw new Error('cannot')
  }
  await rejects(other.publishNow(), 'publish')
  other.siteFiles.takeOff = failing
  await other.publisher.discard()
  assert.equal(other.siteFiles.files.has('rapport.pdf'), false)
  const state = await other.store.read()
  assert.deepEqual([state.operations, state.attachments, state.placed], [[], [], []])
})

test('R31: a name taken since the file was attached gets a new one, the links follow, and the result is stale', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  t.siteFiles.files.set('rapport.pdf', { name: 'rapport.pdf', size: 1, etag: 'other' })
  const { result } = await t.publishNow()
  assert.equal(result, 'stale')
  const state = await t.store.read()
  assert.equal(state.attachments[0].name, 'rapport-2.pdf')
  assert.match(JSON.stringify(state.operations), /\/data\/rapport-2\.pdf/)
  assert.equal(t.siteFiles.placed.length, 0)
  assert.equal((await t.publisher.view()).panel.notice, 'updated')
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(t.siteFiles.files.get('rapport.pdf').etag, 'other')
  assert.equal(t.siteFiles.files.has('rapport-2.pdf'), true)
})

test('R31: a name taken while placing is handled in the same way', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  const place = t.siteFiles.place
  t.siteFiles.place = async (args) => {
    t.siteFiles.files.set('rapport.pdf', { name: 'rapport.pdf', size: 1, etag: 'other' })
    return place(args)
  }
  assert.equal((await t.publishNow()).result, 'stale')
  assert.equal((await t.store.read()).attachments[0].name, 'rapport-2.pdf')
  assert.equal(t.octokit.commits.length, 1)
})

test('R29: a file that does not fit its type, or has the wrong size, stops the publication before anything is placed', async () => {
  const html = setup()
  await html.addOperations(linkTo('a', 'rapport.pdf'))
  await html.attach({ bytes: Buffer.from('<html><script>') })
  await rejects(html.publishNow(), 'publish')
  assert.equal(html.siteFiles.placed.length, 0)
  assert.equal(html.octokit.commits.length, 1)

  const short = setup()
  await short.addOperations(linkTo('a', 'rapport.pdf'))
  await short.attach()
  short.uploads.put('f1', 'original', PDF, 3)
  await rejects(short.publishNow(), 'publish')
  assert.equal(short.siteFiles.placed.length, 0)

  const unfinished = setup()
  await unfinished.addOperations(linkTo('a', 'rapport.pdf'))
  await unfinished.attach({ status: 'uploading' })
  await rejects(unfinished.publishNow(), 'publish')
  assert.equal(unfinished.siteFiles.placed.length, 0)
})

test('R36: a copy that needs longer than the deadline gives continue and the next call finishes it', async () => {
  const t = setup()
  const size = 600 * 1024 * 1024
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach({ size })
  const place = t.siteFiles.place
  let calls = 0
  let received
  t.siteFiles.place = async (args) => {
    calls += 1
    if (calls === 1) {
      await args.save({ uploadId: 'u1', parts: { 1: 'etag' }, expected: null })
      return { done: false }
    }
    received = args.progress
    return place(args)
  }
  assert.equal((await t.publishNow()).result, 'continue')
  assert.deepEqual(t.events.filter(({ type }) => type === 'placing'), [{ type: 'placing', name: 'rapport.pdf', percent: 50 }])
  assert.equal(t.octokit.commits.length, 1)
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(received.uploadId, 'u1')
  assert.equal(t.events.at(-1).type, 'progress')
  assert.ok(t.events.some(({ type, percent }) => type === 'placing' && percent === 100))
})

test('view gives the state of the contract', async () => {
  const t = setup()
  await t.addOperations(replace('a', 'Bureau 12'))
  const view = await t.publisher.view()
  assert.deepEqual(Object.keys(view).sort(), ['attachments', 'busy', 'limitReached', 'messages', 'panel', 'publications', 'version'])
  assert.equal(view.panel.kind, 'draft')
  assert.equal(view.panel.count, 1)
  assert.equal(view.panel.pages[0].id, 'home')
  assert.equal(view.panel.error, null)
  assert.equal(view.busy, null)
  assert.equal(view.version, (await t.publisher.currentDraft()).version)
})

test('R35: the reduced photo is what is placed, under the name of the attached photo', async () => {
  const t = setup()
  const reduced = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
  await t.store.update((state) => ({
    ...state,
    attachments: [{ id: 'p1', name: 'portrait.jpg', type: 'JPEG', size: 9_000_000, photoSize: reduced.length, uploadId: 'u', status: 'ready' }],
    operations: [{ id: 'ph', action: 'set_photo', args: { fileId: 'p1' }, summary: 'Photo' }],
  }))
  t.uploads.put('p1', 'original', Buffer.from([0xff, 0xd8, 0xff]), 9_000_000)
  t.uploads.put('p1', 'photo.jpg', reduced)
  assert.equal((await t.publishNow()).result, 'done')
  assert.deepEqual(t.siteFiles.placed, [{ fileId: 'p1', variant: 'photo.jpg', name: 'portrait.jpg' }])
  assert.match(await t.source(HOME), /data\/portrait\.jpg/)
})

test('R31: after a name taken while placing, the draft shows no failure and nothing stays pending', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  const place = t.siteFiles.place
  t.siteFiles.place = async (args) => {
    t.siteFiles.files.set('rapport.pdf', { name: 'rapport.pdf', size: 1, etag: 'other' })
    return place(args)
  }
  assert.equal((await t.publishNow()).result, 'stale')
  assert.equal((await t.store.read()).publishing, null)
  const view = await t.publisher.view()
  assert.equal(view.panel.error, null)
  assert.equal(view.panel.notice, 'updated')
})

test('a commit error followed by a failed lookup leaves the placed files on the site', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  t.repository.commit = async () => {
    throw new Error('timeout')
  }
  t.repository.findPublication = async () => {
    throw new Error('github down')
  }
  await rejects(t.publishNow(), 'publish')
  assert.equal(t.siteFiles.files.has('rapport.pdf'), true)
  assert.equal((await t.store.read()).placed.length, 1)
})

test('discard finishes an interrupted publication that reached main instead of taking its files off', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  crashAfterCommit(t)
  await assert.rejects(t.publishNow(), /died/)
  await t.publisher.discard()
  assert.equal(t.siteFiles.files.has('rapport.pdf'), true)
  assert.equal(t.octokit.commits.length, 2)
})

test('discard empties the draft and removes the attached files, and leaves what is published', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  assert.equal((await t.publishNow()).result, 'done')
  await t.addOperations(replace('b', 'Bureau 12'))
  await t.attach({ id: 'f2', name: 'autre.pdf' })
  await t.store.update((state) => ({ ...state, messages: [{ id: 'u1', from: 'user', text: 'Bonjour', files: [], failed: false }] }))
  await t.publisher.discard()
  const state = await t.store.read()
  assert.deepEqual([state.operations, state.attachments, state.messages], [[], [], []])
  assert.deepEqual(t.uploads.removed, ['f2'])
  assert.equal(t.siteFiles.files.has('rapport.pdf'), true)
})

test('R31: a renamed photo keeps its set_photo operation in the draft', async () => {
  const t = setup({ site: [{ name: 'photoweb.jpg', size: 10 }, { name: 'portrait.jpg', size: 1, etag: 'other' }] })
  await t.store.update((state) => ({
    ...state,
    attachments: [{ id: 'p1', name: 'portrait.jpg', type: 'JPEG', size: 3, photoSize: 3, uploadId: 'u', status: 'ready' }],
    operations: [{ id: 'ph', action: 'set_photo', args: { fileId: 'p1', name: 'portrait.jpg' }, summary: 'Photo' }],
  }))
  t.uploads.put('p1', 'original', Buffer.from([0xff, 0xd8, 0xff]), 3)
  assert.equal((await t.publishNow()).result, 'stale')
  const state = await t.store.read()
  assert.equal(state.attachments[0].name, 'portrait-2.jpg')
  assert.equal(state.operations.length, 1)
  assert.ok((await t.publisher.currentDraft()).changes.count > 0)
  assert.equal((await t.store.read()).messages.length, 0)
})

test('an empty draft is refused and nothing is committed', async () => {
  const t = setup()
  await rejects(t.publishNow(), 'refused')
  assert.equal(t.octokit.commits.length, 1)
  assert.equal(await t.publisher.lastPublication(), null)
})

test('HeadMoved with the same version is tried 3 more times, then the files are taken off', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  let commits = 0
  t.repository.commit = async () => {
    commits += 1
    throw new HeadMoved()
  }
  await rejects(t.publishNow(), 'publish')
  assert.equal(commits, 4)
  assert.equal(t.siteFiles.files.has('rapport.pdf'), false)
  assert.equal((await t.store.read()).placed.length, 0)
})

test('after HeadMoved, the stored intent names the commit the publication is made on', async () => {
  const t = setup()
  await t.addOperations(replace('a', 'Bureau 12'))
  const commit = t.repository.commit
  let moved = null
  let parent = null
  t.repository.commit = async (args) => {
    if (moved) parent = (await t.store.read()).publishing.parent
    moved ??= t.octokit.addCommit({ [CV]: 'changed elsewhere' })
    return commit(args)
  }
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(parent, moved)
})

test('the summary of a single long title is in the singular', () => {
  assert.equal(summaryOf({ titles: ['x'.repeat(80)] }), "content: mise à jour d'une partie du site")
  assert.equal(summaryOf({ titles: ['x'.repeat(40), 'y'.repeat(40)] }), 'content: mise à jour de 2 parties du site')
})

test('a copy left under the same name by another variant is taken off and the right one placed', async () => {
  const t = setup()
  const reduced = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
  const original = { fileId: 'p1', variant: 'original', name: 'portrait.jpg', size: 9_000_000, contentType: 'image/jpeg', etag: 'p1-original' }
  t.siteFiles.files.set('portrait.jpg', { name: 'portrait.jpg', size: 9_000_000, etag: 'p1-original' })
  await t.store.update((state) => ({
    ...state,
    attachments: [{ id: 'p1', name: 'portrait.jpg', type: 'JPEG', size: 9_000_000, photoSize: reduced.length, uploadId: 'u', status: 'ready' }],
    operations: [{ id: 'ph', action: 'set_photo', args: { fileId: 'p1' }, summary: 'Photo' }],
    placed: [original],
  }))
  t.uploads.put('p1', 'original', Buffer.from([0xff, 0xd8, 0xff]), 9_000_000)
  t.uploads.put('p1', 'photo.jpg', reduced)
  assert.equal((await t.publishNow()).result, 'done')
  assert.deepEqual(t.siteFiles.removed, ['portrait.jpg'])
  assert.deepEqual(t.siteFiles.placed, [{ fileId: 'p1', variant: 'photo.jpg', name: 'portrait.jpg' }])
})

test('unfinished copies are abandoned when no longer wanted, and by discard', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  const stale = { id: 'old', place: [{ fileId: 'f0', variant: 'original', name: 'vieux.pdf' }], progress: { 'place/vieux.pdf': { uploadId: 'u0', parts: {} } } }
  await t.store.update((state) => ({ ...state, publishing: stale }))
  assert.equal((await t.publishNow()).result, 'done')
  assert.deepEqual(t.siteFiles.abandoned, [{ name: 'vieux.pdf', uploadId: 'u0' }])

  const other = setup()
  await other.store.update((state) => ({
    ...state,
    publishing: { ...stale, place: [{ fileId: 'f1', variant: 'original', name: 'rapport.pdf' }], progress: { 'place/rapport.pdf': { uploadId: 'u1', parts: {} } } },
  }))
  await other.publisher.discard()
  assert.deepEqual(other.siteFiles.abandoned, [{ name: 'rapport.pdf', uploadId: 'u1' }])
  assert.equal((await other.store.read()).publishing, null)
})

test('view finishes an interrupted publication under the publish lease', async () => {
  const t = setup()
  await t.store.update((state) => ({ ...state, publishing: { id: 'gone', place: [], progress: {} } }))
  let busy
  t.repository.findPublication = async () => {
    busy = (await t.store.read()).busy?.kind
    return null
  }
  await t.publisher.view()
  assert.equal(busy, 'publish')
  assert.equal((await t.store.read()).busy, null)
})

test('the panel shows the new photo through a link to its private copy', async () => {
  const t = setup()
  await t.store.update((state) => ({
    ...state,
    attachments: [{ id: 'p1', name: 'portrait.jpg', type: 'JPEG', size: 9, photoSize: 7, uploadId: 'u', status: 'ready' }],
    operations: [{ id: 'ph', action: 'set_photo', args: { fileId: 'p1' }, summary: 'Photo' }],
  }))
  const { changes } = await t.publisher.currentDraft()
  const photo = changes.pages.flatMap(({ locales }) => locales.flatMap((entry) => entry.changes)).find(({ kind }) => kind === 'photo')
  assert.equal(photo.photo.after.url, 'https://private/files/p1/photo.jpg?signed')
  assert.equal(photo.photo.before.url, 'https://brigitte-le-roux.com/data/photoweb.jpg')
})

test('a copy completed before a crash is ours: it is kept under its name, not renamed', async () => {
  const t = setup({ site: [{ name: 'rapport.pdf', size: PDF.length, etag: 'done-etag' }] })
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  await t.store.update((state) => ({
    ...state,
    publishing: { id: 'earlier', progress: { 'place/rapport.pdf': { uploadId: 'u1', parts: {}, expected: 'done-etag' } }, place: [{ fileId: 'f1', variant: 'original', name: 'rapport.pdf' }] },
  }))
  assert.equal((await t.publishNow()).result, 'done')
  const state = await t.store.read()
  assert.equal(t.siteFiles.files.get('rapport.pdf').etag, 'done-etag')
  assert.equal(t.siteFiles.files.has('rapport-2.pdf'), false)
  assert.equal(t.octokit.commits.length, 2)
  assert.equal(state.attachments.length, 0)
})

const fileChangesOf = async (name, options) => {
  const t = setup()
  await t.addOperations(linkTo('a', name))
  await t.attach({ name, ...options })
  const { changes } = await t.publisher.currentDraft()
  return changes.pages.find(({ id }) => id === 'files').locales[0].changes
}

test('an added picture of up to 10 MB has a preview from its private copy', async () => {
  const limit = 10 * 1024 * 1024
  const [small] = await fileChangesOf('nuage.png', { size: limit })
  assert.equal(small.picture.url, 'https://private/files/f1/original?signed')
  const [heavy] = await fileChangesOf('nuage.png', { size: limit + 1 })
  assert.ok(!('picture' in heavy))
})

test('a file that is no picture, or a picture not arrived yet, has no preview', async () => {
  const [pdf] = await fileChangesOf('rapport.pdf')
  assert.ok(!('picture' in pdf))
  const [awaited] = await fileChangesOf('nuage.png', { status: 'sending' })
  assert.ok(!('picture' in awaited))
})


test('the address of a preview is not kept with the publication being made', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'nuage.png'))
  await t.attach({ name: 'nuage.png', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]) })
  const commit = t.repository.commit
  let placed
  t.repository.commit = async (args) => {
    placed = (await t.store.read()).publishing.place
    return commit(args)
  }
  await t.publishNow()
  assert.ok(!('pictureUrl' in placed[0]))
})

test('the private copies of published files are deleted once the publication is done', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(t.uploads.copies.size, 0)
})

test('the copies of a file that was not published are kept', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  await t.attach({ id: 'f2', name: 'autre.pdf' })
  await t.publishNow()
  assert.deepEqual([...t.uploads.copies.keys()], ['f2/original'])
})

test('a failure to delete the private copies still finishes the publication', async () => {
  const t = setup()
  await t.addOperations(linkTo('a', 'rapport.pdf'))
  await t.attach()
  t.uploads.deleteCopies = async () => {
    throw new Error('cannot')
  }
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal((await t.store.read()).publishing, null)
  assert.equal((await t.publisher.view()).panel.kind, 'published')
})

test('a replacement stays in the draft, although the attached file has another name', async () => {
  const t = setup({ site: [{ name: 'GDA_Poster.pdf', size: 10 }] })
  await t.attach({ name: 'GDA_Poster-2.pdf' })
  await t.store.update((state) => ({ ...state, attachments: state.attachments.map((a) => ({ ...a, given: 'gda_poster.pdf' })) }))
  await t.addOperations({ id: 'o1', action: 'replace_file', args: { name: 'GDA_Poster.pdf', fileId: 'f1' }, summary: 's' })
  assert.deepEqual((await t.publisher.currentDraft()).failed, [])
})
