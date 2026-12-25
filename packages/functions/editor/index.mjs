import { randomUUID } from 'node:crypto'
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime'
import { CloudFrontClient } from '@aws-sdk/client-cloudfront'
import { serve } from '@hono/node-server'
import { createApp } from './lib/app.mjs'
import { makeAssistant } from './lib/assistant/loop.mjs'
import { makeModel } from './lib/assistant/model.mjs'
import { makeCache } from './lib/files/cache.mjs'
import { makeS3Client } from './lib/files/s3-client.mjs'
import { makeSiteFiles } from './lib/files/site.mjs'
import { makeUploads } from './lib/files/uploads.mjs'
import { getOctokit } from './lib/github/client.mjs'
import { makeRepository } from './lib/github/repository.mjs'
import { makeLog } from './lib/http/log.mjs'
import { makeVerifier } from './lib/http/session.mjs'
import { makePublisher } from './lib/publish/publish.mjs'
import { makeBucket } from './lib/store/bucket.mjs'
import { makeSettings } from './lib/store/settings.mjs'
import { makeStateStore } from './lib/store/state.mjs'
import { sweep } from './lib/store/sweep.mjs'
import { makeUsage } from './lib/store/usage.mjs'
import instructions from './instructions.md'

const env = process.env
const now = () => new Date()
const s3 = makeS3Client()
const log = makeLog()

const bucket = makeBucket({ client: s3, name: env.PRIVATE_BUCKET })
const store = makeStateStore({ bucket, now, log })
const usage = makeUsage({ bucket, now, limit: Number(env.DAILY_MESSAGE_LIMIT ?? 100) })
const siteFiles = makeSiteFiles({ client: s3, siteBucket: env.SITE_BUCKET, privateBucket: env.PRIVATE_BUCKET })
const uploads = makeUploads({ client: s3, bucket: env.PRIVATE_BUCKET, store, siteFiles })
const cache = makeCache({ client: new CloudFrontClient({}), distributionId: env.SITE_DISTRIBUTION_ID })

// The GitHub credentials are fetched on first use, so that a slow start does not fail the health check.
let repo = null
const repository = Object.fromEntries(
  ['head', 'snapshot', 'readAt', 'commit', 'findPublication', 'deployment'].map((name) => [
    name,
    async (...args) => {
      repo ??= makeRepository({ octokit: await getOctokit(), repo: env.GITHUB_REPO })
      return repo[name](...args)
    },
  ]),
)

const publisher = makePublisher({
  store, repository, siteFiles, cache, uploads, now, newId: randomUUID, siteOrigin: env.SITE_ORIGIN, limitReached: usage.reached,
})
const model = makeModel({ client: new BedrockRuntimeClient({}), modelId: env.MODEL_ID })
const assistant = makeAssistant({ model, instructions, publisher, store, uploads, siteFiles, now, log })

const app = createApp({
  verify: makeVerifier({ userPoolId: env.USER_POOL_ID, clientId: env.USER_POOL_CLIENT_ID }),
  store,
  usage,
  publisher,
  assistant,
  uploads,
  settings: makeSettings({ bucket }),
  sweep: () => sweep({ bucket, now }),
  // Nothing published yet, or a publication recorded without its commit, means nothing to wait for.
  deployment: async () => {
    const last = await publisher.lastPublication()
    return last?.sha ? repository.deployment(last.sha) : 'updated'
  },
  log,
  now,
  newId: randomUUID,
})
serve({ fetch: app.fetch, port: Number(env.PORT ?? 8080) })
