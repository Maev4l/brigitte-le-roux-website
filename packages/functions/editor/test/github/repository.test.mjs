import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeRepository, HeadMoved } from '../../lib/github/repository.mjs'
import { makeFakeOctokit } from '../fakes/github.mjs'

const HOME = 'packages/website/content/pages/home.fr.md'
const FR = 'packages/website/content/i18n/fr.json'
const EN = 'packages/website/content/i18n/en.json'
const IDENTITY = 'packages/website/content/identity.json'
const WORKFLOW = '.github/workflows/deploy-website.yml'

const setup = (extra = {}, clock = { t: Date.parse('2026-12-21T10:00:00Z') }) => {
  const octokit = makeFakeOctokit({
    now: () => clock.t,
    files: {
      [HOME]: '---\ntitle: "Accueil é"\n---\nBonjour\u00a0!',
      'packages/website/content/pages/livres/cigda.fr.md': 'cigda',
      [FR]: '{"a":"é"}',
      [EN]: '{"a":"e"}',
      [IDENTITY]: '{}',
      [WORKFLOW]: 'on: push',
      'packages/website/src/x.astro': 'x',
      ...extra,
    },
  })
  const repository = makeRepository({ octokit, repo: 'owner/name', now: () => clock.t })
  return { octokit, repository, clock }
}

test('head returns the sha of main', async () => {
  const { octokit, repository } = setup()
  assert.equal(await repository.head(), octokit.commits.at(-1).sha)
})

test('snapshot holds the pages, both i18n files and identity.json only', async () => {
  const { repository } = setup()
  const snap = await repository.snapshot(await repository.head())
  assert.deepEqual(
    [...snap.files.keys()].sort(),
    [EN, FR, IDENTITY, HOME, 'packages/website/content/pages/livres/cigda.fr.md'].sort(),
  )
  assert.equal(snap.files.get(HOME).source, '---\ntitle: "Accueil é"\n---\nBonjour\u00a0!')
  assert.match(snap.files.get(HOME).blob, /^[0-9a-f]{40}$/)
})

test('readAt reads the given paths and skips missing ones', async () => {
  const { repository } = setup()
  const sha = await repository.head()
  const map = await repository.readAt(sha, [HOME, 'packages/website/content/pages/nope.fr.md'])
  assert.deepEqual([...map.keys()], [HOME])
})

test('files are cached by blob', async () => {
  const { octokit, repository } = setup()
  const sha = await repository.head()
  await repository.snapshot(sha)
  const first = octokit.calls.filter((c) => c === 'getBlob').length
  await repository.snapshot(sha)
  await repository.readAt(sha, [HOME])
  assert.equal(octokit.calls.filter((c) => c === 'getBlob').length, first)
})

test('commit sends one createCommitOnBranch and accents survive a round trip', async () => {
  const { octokit, repository } = setup()
  const parent = await repository.head()
  const source = '---\ntitle: "Été à Paris"\n---\n« Bonjour\u00a0! » œuvre'
  const { sha } = await repository.commit({ parent, files: new Map([[HOME, source]]), message: 'm' })
  assert.equal(octokit.calls.filter((c) => c === 'createCommitOnBranch').length, 1)
  assert.equal(await repository.head(), sha)
  const back = await repository.readAt(sha, [HOME])
  assert.equal(back.get(HOME).source, source)
})

for (const [path, refusal] of [
  [WORKFLOW, /path not allowed/],
  ['packages/website/content/pages/../../x.md', /path not allowed/],
  ['packages/website/content/pages/new-page.fr.md', /not in the parent commit/],
  ['packages/website/src/x.astro', /path not allowed/],
]) {
  test(`commit refuses ${path} before any commit request`, async () => {
    const { octokit, repository } = setup({ 'packages/website/content/pages/../../x.md': 'x' })
    const parent = await repository.head()
    await assert.rejects(repository.commit({ parent, files: new Map([[path, 'x']]), message: 'm' }), refusal)
    assert.equal(octokit.calls.includes('createCommitOnBranch'), false)
  })
}

test('commit turns STALE_DATA into HeadMoved', async () => {
  const { octokit, repository } = setup()
  const parent = await repository.head()
  octokit.addCommit({ [HOME]: 'changed elsewhere' })
  await assert.rejects(
    repository.commit({ parent, files: new Map([[HOME, 'x']]), message: 'm' }),
    HeadMoved,
  )
})

test('findPublication finds the commit among the last 50 by its trailer only', async () => {
  const { octokit, repository } = setup()
  const sha = octokit.addCommit({ [HOME]: 'a' }, undefined, 'content: a\n\nPublication-Id: abc123')
  octokit.addCommit({ [HOME]: 'b' }, undefined, 'content: undo abc123\n\nPublication-Id: abc1234')
  assert.deepEqual(await repository.findPublication('abc123'), { sha })
  assert.equal(await repository.findPublication('abc12'), null)
  assert.equal(await repository.findPublication('zzz'), null)
})

const run = (octokit, sha, status, conclusion, created, id) =>
  octokit.runs.push({
    id,
    head_sha: sha,
    head_branch: 'main',
    status,
    conclusion,
    created_at: created,
  })

test('deployment states', async () => {
  const { octokit, repository, clock } = setup()
  const sha = octokit.addCommit({ [HOME]: 'a' })
  const at = new Date(clock.t).toISOString()

  assert.equal(await repository.deployment(sha), 'updating')

  run(octokit, sha, 'queued', null, at, 1)
  assert.equal(await repository.deployment(sha), 'updating')
  octokit.runs[0].status = 'in_progress'
  assert.equal(await repository.deployment(sha), 'updating')
  octokit.runs[0].status = 'completed'
  octokit.runs[0].conclusion = 'success'
  assert.equal(await repository.deployment(sha), 'updated')
  octokit.runs[0].conclusion = 'failure'
  assert.equal(await repository.deployment(sha), 'failed')
})

test('no run 10 minutes after the commit is failed', async () => {
  const { octokit, repository, clock } = setup()
  const sha = octokit.addCommit({ [HOME]: 'a' })
  clock.t += 9 * 60_000
  assert.equal(await repository.deployment(sha), 'updating')
  clock.t += 2 * 60_000
  assert.equal(await repository.deployment(sha), 'failed')
})

test('a cancelled run gives the state of the next run that started after it', async () => {
  const { octokit, repository, clock } = setup()
  const sha = octokit.addCommit({ [HOME]: 'a' })
  const t0 = new Date(clock.t).toISOString()
  const t1 = new Date(clock.t + 60_000).toISOString()
  const next = octokit.addCommit({ [HOME]: 'b' })
  run(octokit, sha, 'completed', 'cancelled', t0, 1)
  assert.equal(await repository.deployment(sha), 'updating')
  run(octokit, next, 'in_progress', null, t1, 2)
  assert.equal(await repository.deployment(sha), 'updating')
  octokit.runs[1].status = 'completed'
  octokit.runs[1].conclusion = 'success'
  assert.equal(await repository.deployment(sha), 'updated')
  octokit.runs[1].conclusion = 'failure'
  assert.equal(await repository.deployment(sha), 'failed')
})

test('a commit made with a message body is found by its Publication-Id', async () => {
  const { repository } = setup()
  const parent = await repository.head()
  const { sha } = await repository.commit({
    parent,
    files: new Map([[HOME, 'x']]),
    message: 'content: x\n\nPublication-Id: abc',
  })
  assert.deepEqual(await repository.findPublication('abc'), { sha })
})
