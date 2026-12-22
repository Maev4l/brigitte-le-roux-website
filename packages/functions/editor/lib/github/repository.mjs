const CONTENT = 'packages/website/content/'
const PAGES = `${CONTENT}pages/`
const EDITABLE_FILES = new Set([
  `${CONTENT}i18n/fr.json`,
  `${CONTENT}i18n/en.json`,
  `${CONTENT}identity.json`,
])
const WORKFLOW = 'deploy-website.yml'
const DEPLOY_GRACE_MS = 10 * 60_000

export class HeadMoved extends Error {
  constructor() {
    super('main moved since the parent commit')
    this.name = 'HeadMoved'
  }
}

const hasDotSegment = (path) => path.split('/').some((s) => s === '..' || s === '.' || s === '')

// The only paths the assistant may ever write.
const isEditable = (path) => {
  if (hasDotSegment(path)) return false
  return EDITABLE_FILES.has(path) || (path.startsWith(PAGES) && path.endsWith('.md'))
}

const isStale = (error) =>
  (error?.errors ?? []).some((e) => e.type === 'STALE_DATA') ||
  /expected branch to point to/i.test(error?.message ?? '')

export const makeRepository = ({ octokit, repo, now = () => Date.now() }) => {
  const [owner, name] = repo.split('/')
  const base = { owner, repo: name }
  const trees = new Map()
  const blobs = new Map()

  // Commits never change, so their trees are cached for good.
  const tree = async (sha) => {
    if (!trees.has(sha)) {
      const { data } = await octokit.rest.git.getTree({ ...base, tree_sha: sha, recursive: 'true' })
      if (data.truncated) throw new Error('tree too large')
      const editable = new Map()
      for (const entry of data.tree) {
        if (entry.type === 'blob' && isEditable(entry.path)) editable.set(entry.path, entry.sha)
      }
      trees.set(sha, editable)
    }
    return trees.get(sha)
  }

  const source = async (blob) => {
    if (!blobs.has(blob)) {
      const { data } = await octokit.rest.git.getBlob({ ...base, file_sha: blob })
      blobs.set(blob, Buffer.from(data.content, 'base64').toString('utf8'))
    }
    return blobs.get(blob)
  }

  const readAt = async (sha, paths) => {
    const known = await tree(sha)
    const entries = await Promise.all(
      paths
        .filter((p) => known.has(p))
        .map(async (p) => [p, { source: await source(known.get(p)), blob: known.get(p) }]),
    )
    return new Map(entries)
  }

  const head = async () => {
    const { data } = await octokit.rest.git.getRef({ ...base, ref: 'heads/main' })
    return data.object.sha
  }

  const snapshot = async (sha) => ({ sha, files: await readAt(sha, [...(await tree(sha)).keys()]) })

  const commit = async ({ parent, files, message }) => {
    const paths = [...files.keys()]
    const forbidden = paths.find((p) => !isEditable(p))
    if (forbidden) throw new Error(`path not allowed: ${forbidden}`)
    const known = await tree(parent)
    const unknown = paths.find((p) => !known.has(p))
    if (unknown) throw new Error(`path not in the parent commit: ${unknown}`)
    const [headline, ...rest] = message.split('\n')
    const input = {
      branch: { repositoryNameWithOwner: repo, branchName: 'main' },
      expectedHeadOid: parent,
      message: rest.length ? { headline, body: rest.join('\n').trim() } : { headline },
      fileChanges: {
        additions: paths.map((path) => ({
          path,
          contents: Buffer.from(files.get(path), 'utf8').toString('base64'),
        })),
      },
    }
    try {
      const data = await octokit.graphql(
        `mutation ($input: CreateCommitOnBranchInput!) {
          createCommitOnBranch(input: $input) { commit { oid } }
        }`,
        { input },
      )
      return { sha: data.createCommitOnBranch.commit.oid }
    } catch (error) {
      if (isStale(error)) throw new HeadMoved()
      throw error
    }
  }

  const findPublication = async (id) => {
    const { data } = await octokit.rest.repos.listCommits({ ...base, sha: 'main', per_page: 50 })
    const trailer = `Publication-Id: ${id}`
    const found = data.find((c) => c.commit.message.split('\n').some((line) => line.trim() === trailer))
    return found ? { sha: found.sha } : null
  }

  const runs = async (params) => {
    const { data } = await octokit.rest.actions.listWorkflowRuns({
      ...base,
      workflow_id: WORKFLOW,
      per_page: 50,
      ...params,
    })
    return [...data.workflow_runs].sort((a, b) => a.created_at.localeCompare(b.created_at))
  }

  const outcome = (run) => {
    if (run.status !== 'completed') return 'updating'
    return run.conclusion === 'success' ? 'updated' : 'failed'
  }

  const deployment = async (sha) => {
    const { data } = await octokit.rest.git.getCommit({ ...base, commit_sha: sha })
    const overdue = now() - Date.parse(data.committer.date) > DEPLOY_GRACE_MS
    const none = overdue ? 'failed' : 'updating'

    let run = (await runs({ head_sha: sha })).at(-1)
    if (!run) return none
    // A cancelled run was replaced by a later one; follow the chain.
    while (run.status === 'completed' && run.conclusion === 'cancelled') {
      const after = run
      run = (await runs({ branch: 'main' })).find((r) => r.created_at > after.created_at)
      if (!run) return none
    }
    return outcome(run)
  }

  return { head, snapshot, readAt, commit, findPublication, deployment }
}
