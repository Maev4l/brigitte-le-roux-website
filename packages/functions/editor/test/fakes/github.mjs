import { createHash } from 'node:crypto'

const blobSha = (buffer) =>
  createHash('sha1').update(`blob ${buffer.length}\0`).update(buffer).digest('hex')

// In-memory stand-in for the Octokit calls the repository module makes.
// `calls` records every request by name so tests can count them.
export const makeFakeOctokit = ({ files = {}, now = () => Date.now() } = {}) => {
  const commits = []
  const blobs = new Map()
  const runs = []
  const calls = []
  let staleNext = false

  const addCommit = (changes, date = new Date(now()).toISOString()) => {
    const parent = commits.at(-1)
    const tree = new Map(parent ? parent.tree : [])
    for (const [path, source] of Object.entries(changes)) {
      const buffer = Buffer.from(source, 'utf8')
      const sha = blobSha(buffer)
      blobs.set(sha, buffer)
      tree.set(path, sha)
    }
    const sha = createHash('sha1').update(`commit ${commits.length} ${date}`).digest('hex')
    const commit = { sha, tree, date, message: '' }
    commits.push(commit)
    return sha
  }
  addCommit(files)

  const find = (sha) => {
    const commit = commits.find((c) => c.sha === sha)
    if (!commit) throw Object.assign(new Error('Not Found'), { status: 404 })
    return commit
  }

  const octokit = {
    calls,
    commits,
    runs,
    addCommit: (changes, date, message = '') => {
      const sha = addCommit(changes, date)
      commits.at(-1).message = message
      return sha
    },
    failNextCommitWithStale: () => {
      staleNext = true
    },
    rest: {
      git: {
        getRef: async () => {
          calls.push('getRef')
          return { data: { object: { sha: commits.at(-1).sha } } }
        },
        getTree: async ({ tree_sha }) => {
          calls.push('getTree')
          const commit = find(tree_sha)
          return {
            data: {
              truncated: false,
              tree: [...commit.tree].map(([path, sha]) => ({ path, sha, type: 'blob' })),
            },
          }
        },
        getBlob: async ({ file_sha }) => {
          calls.push('getBlob')
          return { data: { content: blobs.get(file_sha).toString('base64'), encoding: 'base64' } }
        },
        getCommit: async ({ commit_sha }) => {
          calls.push('getCommit')
          return { data: { committer: { date: find(commit_sha).date } } }
        },
      },
      repos: {
        listCommits: async ({ per_page }) => {
          calls.push('listCommits')
          const list = [...commits].reverse().slice(0, per_page)
          return { data: list.map((c) => ({ sha: c.sha, commit: { message: c.message } })) }
        },
      },
      actions: {
        listWorkflowRuns: async ({ head_sha, branch }) => {
          calls.push('listWorkflowRuns')
          const list = runs.filter(
            (r) => (!head_sha || r.head_sha === head_sha) && (!branch || r.head_branch === branch),
          )
          return { data: { workflow_runs: list } }
        },
      },
    },
    graphql: async (_query, variables) => {
      calls.push('createCommitOnBranch')
      const { input } = variables
      if (staleNext || input.expectedHeadOid !== commits.at(-1).sha) {
        staleNext = false
        throw Object.assign(new Error('Expected branch to point to X'), {
          errors: [{ type: 'STALE_DATA', message: 'Expected branch to point to X' }],
        })
      }
      const changes = {}
      for (const { path, contents } of input.fileChanges.additions) {
        changes[path] = Buffer.from(contents, 'base64').toString('utf8')
      }
      const sha = addCommit(changes)
      const { headline, body } = input.message
      commits.at(-1).message = body ? `${headline}\n\n${body}` : headline
      return { createCommitOnBranch: { commit: { oid: sha } } }
    },
  }
  return octokit
}
