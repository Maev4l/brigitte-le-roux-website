import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CV, HOME, crashAfterCommit, deleteFile, linkTo, onSite, replace, replaceFile, setup } from '../helpers/publisher.mjs'

const NOW = new Date('2026-12-21T10:00:00Z').getTime()

// A new version of `name`, attached by the user, to take its place.
const newVersion = async (t, name, fileId = 'f1') => {
  await t.attach({ id: fileId, name: name.replace('.', '-2.'), given: name })
  await t.addOperations(replaceFile(name, fileId))
}

const replacing = async (names = ['a.pdf']) => {
  const t = setup({ site: names.map((name) => onSite(name)) })
  for (const [index, name] of names.entries()) await newVersion(t, name, `f${index + 1}`)
  return t
}

// One replacement, one deletion and one new file linked from the home page.
const everything = async () => {
  const t = setup({ site: [onSite('a.pdf'), onSite('old.pdf')] })
  await newVersion(t, 'a.pdf')
  await t.attach({ id: 'f2', name: 'new.pdf' })
  await t.addOperations(deleteFile('old.pdf'), linkTo('n', 'new.pdf'))
  return t
}

const listed = async (t) => t.siteFiles.list()
const etagOf = (t, name) => t.siteFiles.files.get(name)?.etag

// Makes one method of a fake fail until the returned function puts it back.
const breaking = (object, method, when = () => true) => {
  const real = object[method]
  object[method] = async (...args) => {
    if (when(...args)) throw new Error(`${method} failed`)
    return real(...args)
  }
  return () => {
    object[method] = real
  }
}

test('the order is archive, new files, prepared copies, commit, swap, delete, cache', async () => {
  const t = await everything()
  const calls = []
  const record = (object, method, say) => {
    const real = object[method]
    object[method] = async (args) => {
      calls.push(say(args))
      return real(args)
    }
  }
  for (const method of ['archive', 'place', 'prepare', 'swap', 'takeOff']) record(t.siteFiles, method, ({ name }) => `${method} ${name}`)
  record(t.repository, 'commit', () => 'commit')
  record(t.cache, 'clear', (names) => `clear ${names}`)
  assert.equal((await t.publishNow()).result, 'done')
  assert.deepEqual(calls, ['archive a.pdf', 'archive old.pdf', 'place new.pdf', 'prepare a.pdf', 'commit', 'swap a.pdf', 'takeOff old.pdf', 'clear a.pdf,old.pdf'])
  assert.deepEqual((await t.store.read()).attachments, [])
  assert.equal(t.uploads.copies.size, 0)
  assert.equal((await t.store.read()).publishing, null)
})

test('UI-11: a publication of files only makes no commit, and is recorded like any other', async () => {
  const t = await replacing()
  const commits = t.octokit.commits.length
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(t.octokit.commits.length, commits)
  const { publications, panel } = await t.publisher.view()
  assert.deepEqual(publications.map(({ count, pageCount }) => ({ count, pageCount })), [{ count: 1, pageCount: 0 }])
  assert.equal((await t.publisher.lastPublication()).sha, null)
  assert.equal(panel.kind, 'published')
  assert.equal(etagOf(t, 'a.pdf'), 'f1-original')
})

test('an attached file without an answer is neither published nor lost', async () => {
  const t = setup({ site: [onSite('paper.pdf')] })
  await t.attach({ name: 'paper-2.pdf', given: 'paper.pdf' })
  await t.addOperations(replace('a', 'Bureau 12'))
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(etagOf(t, 'paper.pdf'), 'old')
  assert.deepEqual(t.siteFiles.placed, [])
  assert.deepEqual((await t.store.read()).attachments.map(({ id }) => id), ['f1'])
})

test('a replacement and a change of a page are published together', async () => {
  const t = await replacing()
  await t.addOperations(replace('b', 'Bureau 12'))
  const commits = t.octokit.commits.length
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(t.octokit.commits.length, commits + 1)
  const { publications } = await t.publisher.view()
  assert.deepEqual(publications.map(({ count, pageCount }) => ({ count, pageCount })), [{ count: 2, pageCount: 1 }])
})

test('a new file can take the name of one deleted earlier', async () => {
  const t = setup({ site: [onSite('a.pdf')] })
  await t.addOperations(deleteFile('a.pdf'))
  assert.equal((await t.publishNow()).result, 'done')
  await t.attach({ id: 'f2', name: 'a.pdf' })
  await t.addOperations(linkTo('n', 'a.pdf'))
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(etagOf(t, 'a.pdf'), 'f2-original')
})

for (const [step, object, method] of [
  ['archive', 'siteFiles', 'archive'],
  ['place', 'siteFiles', 'place'],
  ['prepare', 'siteFiles', 'prepare'],
  ['commit', 'repository', 'commit'],
]) {
  test(`UI-13: a failure of ${step} leaves the site as it was`, async () => {
    const t = await everything()
    const before = await listed(t)
    breaking(t[object], method)
    await assert.rejects(t.publishNow(), { code: 'publish' })
    assert.deepEqual(await listed(t), before)
    const { panel, publications } = await t.publisher.view()
    assert.deepEqual([panel.kind, panel.error], ['draft', 'failed'])
    assert.deepEqual(publications, [])
  })
}

test('a file replaced on the site during the preparation stops the publication', async () => {
  const t = await everything()
  const commits = t.octokit.commits.length
  const prepare = t.siteFiles.prepare
  t.siteFiles.prepare = async (args) => {
    t.siteFiles.files.set('a.pdf', onSite('a.pdf', { etag: 'newer' }))
    return prepare(args)
  }
  assert.equal((await t.publishNow()).result, 'stale')
  assert.equal(t.octokit.commits.length, commits)
  assert.equal(t.siteFiles.files.has('new.pdf'), false)
  assert.deepEqual(t.siteFiles.abandoned, [{ name: 'a.pdf', uploadId: 'prepare-f1-original' }])
  assert.equal((await t.store.read()).publishing, null)
  assert.equal((await t.publisher.view()).panel.notice, 'updated')
})

test('a file that changed just before its archive stops the publication', async () => {
  const t = await replacing()
  const archive = t.siteFiles.archive
  t.siteFiles.archive = async (args) => {
    t.siteFiles.files.set('a.pdf', onSite('a.pdf', { etag: 'newer' }))
    return archive(args)
  }
  assert.equal((await t.publishNow()).result, 'stale')
  assert.equal(etagOf(t, 'a.pdf'), 'newer')
  assert.equal((await t.publisher.view()).panel.notice, 'updated')
})

test('a file linked again on main during the preparation is not deleted', async () => {
  const t = await everything()
  const prepare = t.siteFiles.prepare
  t.siteFiles.prepare = async (args) => {
    const linked = `${await t.source(CV)}\n[rapport](/data/old.pdf)\n`
    t.octokit.addCommit({ [CV]: linked })
    return prepare(args)
  }
  assert.equal((await t.publishNow()).result, 'stale')
  assert.equal(t.siteFiles.files.has('old.pdf'), true)
  assert.equal(etagOf(t, 'a.pdf'), 'old')
})

// a.pdf is swapped, b.pdf cannot be.
const halfDone = async () => {
  const t = await replacing(['a.pdf', 'b.pdf'])
  const repair = breaking(t.siteFiles, 'swap', ({ name }) => name === 'b.pdf')
  await assert.rejects(t.publishNow(), { code: 'publish' })
  return { t, repair }
}

const filesLeft = (panel) => panel.pages.flatMap(({ locales }) => locales.flatMap(({ changes }) => changes))

test('UI-14: a failure after the pages leaves only what is left to do', async () => {
  const { t, repair } = await halfDone()
  const { panel, publications } = await t.publisher.view()
  assert.deepEqual([panel.kind, panel.count, panel.pageCount, panel.error], ['unfinished', 1, 0, 'failed'])
  const changes = filesLeft(panel)
  assert.equal(changes.length, 1)
  assert.match(changes[0].segments[0].text, /^b\.pdf /)
  assert.equal(changes[0].facts.length, 1)
  assert.deepEqual((await t.store.read()).operations, [])
  assert.deepEqual(publications, [])
  assert.equal(etagOf(t, 'a.pdf'), 'f1-original')
  repair()
  assert.equal((await t.publisher.view()).panel.kind, 'published')
  assert.equal(etagOf(t, 'b.pdf'), 'f2-original')
})

test('a cache that cannot be cleared leaves the publication unfinished', async () => {
  const t = await replacing()
  const repair = breaking(t.cache, 'clear')
  await assert.rejects(t.publishNow(), { code: 'publish' })
  const { panel } = await t.publisher.view()
  assert.equal(panel.kind, 'unfinished')
  assert.equal(panel.count, 1)
  repair()
  assert.equal((await t.publisher.view()).panel.kind, 'published')
  assert.deepEqual(t.cache.cleared, ['a.pdf'])
})

for (const [when, crash] of [
  ['after the commit', (t) => crashAfterCommit(t)],
  [
    'after a swap',
    (t) => {
      const swap = t.siteFiles.swap
      t.siteFiles.swap = async (args) => {
        await swap(args)
        t.siteFiles.swap = swap
        throw new Error('the function died')
      }
    },
  ],
  [
    'before the last write',
    (t) => {
      const { clear } = t.cache
      const { update } = t.store
      t.cache.clear = async (names) => {
        await clear(names)
        t.cache.clear = clear
        // The write that notes the cleared copies goes through, the one that records the publication does not.
        t.store.update = async (change) => {
          t.store.update = async () => {
            t.store.update = update
            throw new Error('the function died')
          }
          return update(change)
        }
      }
    },
  ],
]) {
  test(`opening the page finishes a publication interrupted ${when}, once`, async () => {
    const t = await replacing()
    await t.addOperations(replace('b', 'Bureau 12'))
    const commits = t.octokit.commits.length
    crash(t)
    await assert.rejects(t.publishNow())
    await t.publisher.view()
    const { panel, publications } = await t.publisher.view()
    assert.equal(panel.kind, 'published')
    assert.equal(publications.length, 1)
    assert.equal(t.octokit.commits.length, commits + 1)
    assert.equal(etagOf(t, 'a.pdf'), 'f1-original')
    assert.deepEqual(t.siteFiles.swapped, ['a.pdf'])
  })
}

test('an unfinished publication is finished before anything else is published', async () => {
  const { t, repair } = await halfDone()
  await t.addOperations(replace('later', 'Bureau 12'))
  repair()
  assert.equal((await t.publisher.publish({ version: 'other' })).result, 'done')
  assert.deepEqual((await t.store.read()).operations.map(({ id }) => id), ['later'])
  const { panel, publications } = await t.publisher.view()
  assert.equal(panel.kind, 'draft')
  assert.equal(publications.length, 1)
})

test('discard of an unfinished publication that cannot be finished is refused', async () => {
  const { t } = await halfDone()
  await assert.rejects(t.publisher.discard(), { code: 'publish' })
  const state = await t.store.read()
  assert.ok(state.publishing.online)
  assert.equal(t.uploads.copies.size, 2)
})

test('R28: discard leaves the archived files alone', async () => {
  const t = await replacing()
  await t.addOperations(replace('b', 'Bureau 12'))
  t.repository.commit = async () => {
    throw new Error('github down')
  }
  await assert.rejects(t.publishNow(), { code: 'publish' })
  const { key } = (await t.store.read()).publishing.archived['a.pdf']
  t.bucket.seed(key, {})
  await t.publisher.discard()
  assert.equal((await t.store.read()).publishing, null)
  assert.notEqual(await t.bucket.getJson(key), null)
  assert.deepEqual(t.siteFiles.abandoned, [{ name: 'a.pdf', uploadId: 'prepare-f1-original' }])
})

test('discard is refused while a long copy is still going on', async () => {
  const { t, repair } = await halfDone()
  repair()
  t.siteFiles.swap = async () => 'gone'
  t.siteFiles.prepare = async () => ({ done: false })
  await assert.rejects(t.publisher.discard(), { code: 'publish' })
  assert.ok((await t.store.read()).publishing)
})

test('a file that changed after the pages were published is archived too, then replaced', async () => {
  const t = await replacing()
  await t.addOperations(replace('b', 'Bureau 12'))
  const commit = t.repository.commit
  t.repository.commit = async (args) => {
    const done = await commit(args)
    t.siteFiles.files.set('a.pdf', onSite('a.pdf', { etag: 'newer' }))
    return done
  }
  assert.equal((await t.publishNow()).result, 'done')
  assert.deepEqual(t.siteFiles.archived, [{ name: 'a.pdf', etag: 'old' }, { name: 'a.pdf', etag: 'newer' }])
  assert.equal(etagOf(t, 'a.pdf'), 'f1-original')
})

test('a prepared copy that is gone is prepared again', async () => {
  const t = await replacing()
  let prepares = 0
  const { prepare, swap } = t.siteFiles
  t.siteFiles.prepare = async (args) => {
    prepares += 1
    return prepare(args)
  }
  t.siteFiles.swap = async () => {
    t.siteFiles.swap = swap
    return 'gone'
  }
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(prepares, 2)
  assert.equal(etagOf(t, 'a.pdf'), 'f1-original')
})

// Online, with a replacement whose prepared copy has to be made again, and takes long.
const longCopy = async () => {
  const t = await replacing()
  const { prepare, swap } = t.siteFiles
  const seen = []
  t.siteFiles.swap = async () => {
    t.siteFiles.swap = swap
    t.siteFiles.prepare = async ({ deadline }) => {
      seen.push(deadline)
      return { done: false }
    }
    return 'gone'
  }
  const finish = () => {
    t.siteFiles.prepare = prepare
  }
  return { t, seen, finish }
}

test('opening the page does not wait for a long copy', async () => {
  const { t, seen } = await longCopy()
  assert.equal((await t.publishNow()).result, 'continue')
  seen.length = 0
  const { panel } = await t.publisher.view()
  assert.equal(panel.kind, 'unfinished')
  assert.deepEqual(seen, [NOW + 10_000])
})

test('finishing a long copy answers continue, then done', async () => {
  const { t, finish } = await longCopy()
  assert.equal((await t.publishNow()).result, 'continue')
  assert.equal((await t.publishNow()).result, 'continue')
  finish()
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(etagOf(t, 'a.pdf'), 'f1-original')
})

test('a long archive or preparation before the pages answers continue, and nothing is online', async () => {
  for (const method of ['archive', 'prepare']) {
    const t = await replacing()
    await t.addOperations(replace('b', 'Bureau 12'))
    const commits = t.octokit.commits.length
    const real = t.siteFiles[method]
    t.siteFiles[method] = async () => ({ done: false })
    assert.equal((await t.publishNow()).result, 'continue', method)
    assert.equal(t.octokit.commits.length, commits)
    assert.equal(etagOf(t, 'a.pdf'), 'old')
    t.siteFiles[method] = real
    assert.equal((await t.publishNow()).result, 'done')
  }
})

test('the progress of a long copy is saved, resumed and said', async () => {
  const t = await replacing()
  const { prepare } = t.siteFiles
  let received
  t.siteFiles.prepare = async ({ save }) => {
    await save({ uploadId: 'u1', parts: { 1: 'etag' }, expected: null })
    return { done: false }
  }
  assert.equal((await t.publishNow()).result, 'continue')
  t.siteFiles.prepare = async (args) => {
    received = args.progress
    return prepare(args)
  }
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(received.uploadId, 'u1')
  assert.deepEqual(t.events.filter(({ type }) => type === 'placing'), [{ type: 'placing', name: 'a.pdf', percent: 100 }])
})

test('a retry does not archive the same version twice', async () => {
  const t = await replacing()
  const repair = breaking(t.siteFiles, 'prepare')
  await assert.rejects(t.publishNow(), { code: 'publish' })
  repair()
  assert.equal((await t.publishNow()).result, 'done')
  assert.equal(t.siteFiles.archived.length, 1)
})

test('copies that a new attempt no longer needs are abandoned', async () => {
  const t = await replacing()
  await t.store.update((state) => ({
    ...state,
    publishing: {
      id: 'earlier',
      place: [{ fileId: 'f0', variant: 'original', name: 'vieux.pdf' }],
      replace: [{ fileId: 'f9', variant: 'original', name: 'gone.pdf' }],
      remove: [],
      progress: {
        'place/vieux.pdf': { uploadId: 'u0' },
        'prepare/gone.pdf': { uploadId: 'u1' },
        'archive/gone.pdf': { uploadId: 'u2', key: 'archives/x/gone.pdf' },
      },
    },
  }))
  assert.equal((await t.publishNow()).result, 'done')
  assert.deepEqual(t.siteFiles.abandoned, [
    { name: 'vieux.pdf', uploadId: 'u0' },
    { name: 'gone.pdf', uploadId: 'u1' },
    { key: 'archives/x/gone.pdf', uploadId: 'u2' },
  ])
})

test('a change of a page made during the preparation elsewhere does not stop the publication', async () => {
  const t = await replacing()
  await t.addOperations(replace('b', 'Bureau 12'))
  const prepare = t.siteFiles.prepare
  t.siteFiles.prepare = async (args) => {
    t.octokit.addCommit({ [CV]: `${await t.source(CV)}\nAjout ailleurs.\n` })
    return prepare(args)
  }
  assert.equal((await t.publishNow()).result, 'done')
  assert.match(await t.source(HOME), /Bureau 12/)
})

// A first request that ends with 'continue', the new file already online and the copy of the replacement unfinished.
const spread = async () => {
  const t = await everything()
  const { prepare } = t.siteFiles
  t.siteFiles.prepare = async ({ save }) => {
    await save({ uploadId: 'u1', parts: { 1: 'etag' }, expected: null })
    return { done: false }
  }
  const { version } = await t.publisher.currentDraft()
  assert.equal((await t.publisher.publish({ version })).result, 'continue')
  assert.equal(t.siteFiles.files.has('new.pdf'), true)
  t.siteFiles.prepare = prepare
  return { t, version }
}

for (const [what, change] of [
  ['a file to replace changes on the site', (t) => t.siteFiles.files.set('a.pdf', onSite('a.pdf', { etag: 'newer' }))],
  ['the name of a new file is taken', (t) => t.store.update((state) => ({ ...state, placed: [], publishing: { ...state.publishing, progress: {} } }))],
]) {
  test(`${what} between two requests: the publication is given up`, async () => {
    const { t, version } = await spread()
    await change(t)
    const own = (await t.store.read()).placed.length
    assert.equal((await t.publisher.publish({ version })).result, 'stale')
    // A file that is not known as ours any more stays.
    assert.equal(t.siteFiles.files.has('new.pdf'), own === 0)
    assert.equal((await t.store.read()).publishing, null)
    const { panel } = await t.publisher.view()
    assert.deepEqual([panel.kind, panel.error, panel.notice], ['draft', null, 'updated'])
    if (own) assert.deepEqual(t.siteFiles.abandoned, [{ name: 'a.pdf', uploadId: 'u1' }])
  })
}

for (const [step, object, method] of [
  ['the reading of main', 'repository', 'head'],
  ['the check of the private copies', 'uploads', 'inspect'],
  ['the abandon of an earlier copy', 'siteFiles', 'abandon'],
]) {
  test(`a failure of ${step} in a later request takes the new file off again`, async () => {
    const { t, version } = await spread()
    // A copy of an earlier attempt that this one does not go on with.
    await t.store.update((state) => ({
      ...state,
      publishing: { ...state.publishing, progress: { ...state.publishing.progress, 'prepare/gone.pdf': { uploadId: 'u9' } } },
    }))
    breaking(t[object], method)
    await assert.rejects(t.publisher.publish({ version }))
    assert.equal(t.siteFiles.files.has('new.pdf'), false)
    const state = await t.store.read()
    assert.deepEqual(state.placed, [])
    assert.equal(state.publishFailed, true)
  })
}

test('the new file stays online while it is unknown whether an interrupted commit landed', async () => {
  const { t, version } = await spread()
  breaking(t.repository, 'findPublication')
  await assert.rejects(t.publisher.publish({ version }))
  assert.equal(t.siteFiles.files.has('new.pdf'), true)
})

test('a deletion that fails after the pages is all that is left, and is finished later', async () => {
  const t = await everything()
  const repair = breaking(t.siteFiles, 'takeOff')
  await assert.rejects(t.publishNow(), { code: 'publish' })
  const { panel, publications } = await t.publisher.view()
  assert.deepEqual([panel.kind, panel.count, panel.error], ['unfinished', 1, 'failed'])
  assert.deepEqual(filesLeft(panel).map(({ label }) => label), ['Fichier supprimé'])
  assert.deepEqual(publications, [])
  assert.equal(t.siteFiles.files.has('old.pdf'), true)
  repair()
  assert.equal((await t.publisher.view()).panel.kind, 'published')
  assert.equal(t.siteFiles.files.has('old.pdf'), false)
})

test('a file that changed just before its deletion is archived too, then deleted', async () => {
  const t = setup({ site: [onSite('old.pdf')] })
  await t.addOperations(deleteFile('old.pdf'))
  const { takeOff } = t.siteFiles
  t.siteFiles.takeOff = async (args) => {
    t.siteFiles.takeOff = takeOff
    t.siteFiles.files.set('old.pdf', onSite('old.pdf', { etag: 'newer' }))
    return takeOff(args)
  }
  assert.equal((await t.publishNow()).result, 'done')
  assert.deepEqual(t.siteFiles.archived, [{ name: 'old.pdf', etag: 'old' }, { name: 'old.pdf', etag: 'newer' }])
  assert.equal(t.siteFiles.files.has('old.pdf'), false)
})

test('archiving a version that goes away is not said as putting a file online', async () => {
  const t = setup({ site: [onSite('a.pdf'), onSite('old.pdf')] })
  await newVersion(t, 'a.pdf')
  await t.addOperations(deleteFile('old.pdf'))
  const { archive } = t.siteFiles
  t.siteFiles.archive = async (args) => {
    await args.save({ uploadId: `archive-${args.name}`, key: `archives/x/${args.name}`, parts: { 1: 'etag' } })
    return archive(args)
  }
  assert.equal((await t.publishNow()).result, 'done')
  assert.deepEqual(t.events.filter(({ type }) => type === 'placing'), [])
})

// The pages are online and no file is left, but the publication is not written in the list yet.
const almostRecorded = async () => {
  const t = setup()
  await t.addOperations(replace('b', 'Bureau 12'))
  const { update } = t.store
  t.store.update = async (change) => {
    const next = change(await t.store.read())
    if (next.publications?.length) throw new Error('the function died')
    return update(change)
  }
  await assert.rejects(t.publishNow(), /died/)
  t.store.update = update
  return t
}

test('UI-14: with no file left, a publication not recorded yet is shown as published', async () => {
  const t = await almostRecorded()
  const lease = await t.store.lease('publish', 'busy')
  const { panel, publications } = await t.publisher.view()
  await lease.release()
  assert.deepEqual([panel.kind, panel.count, panel.pageCount, panel.error], ['published', 1, 1, null])
  assert.deepEqual(publications.map(({ id }) => id), [panel.publication.id])
})

test('UI-11: a publication shown as published but not recorded yet is the one the deployment is asked for', async () => {
  const t = await almostRecorded()
  const last = await t.publisher.lastPublication()
  assert.equal(last?.sha, t.octokit.commits.at(-1).sha)
  // The assistant is told of it too: it remembers the last one, so one left out here is never told.
  assert.deepEqual(await t.publisher.publicationsSince(null), [last])
})

test('UI-14: the failure of an unfinished publication stays while the assistant answers', async () => {
  const { t } = await halfDone()
  const lease = await t.store.lease('answer', 'busy')
  const answering = (await t.publisher.view()).panel
  await lease.release()
  assert.deepEqual([answering.kind, answering.error], ['unfinished', 'failed'])
  const publishing = await t.store.lease('publish', 'busy')
  const running = (await t.publisher.view()).panel
  await publishing.release()
  assert.equal(running.error, null)
})
