// Runs the trial requests against the real model, on a copy of the content kept in memory.
// GitHub, S3 and the stored files are fakes: nothing here can reach the repository or the site.
// Usage: MODEL_ID=<model or inference profile> yarn evals [part of a name]
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { makeAssistant } from '../lib/assistant/loop.mjs'
import { makeModel } from '../lib/assistant/model.mjs'
import { setup } from '../test/helpers/publisher.mjs'
import { originalOf, requests } from './requests.mjs'

const modelId = process.env.MODEL_ID
if (!modelId) {
  console.error('Set MODEL_ID to the model or the inference profile to try.')
  process.exit(2)
}

const instructions = readFileSync(fileURLToPath(new URL('../instructions.md', import.meta.url)), 'utf8')
const model = makeModel({ client: new BedrockRuntimeClient({ region: process.env.AWS_REGION ?? 'eu-central-1' }), modelId })
const only = process.argv[2]

const tokensOf = (logs) =>
  logs.filter(({ event }) => event === 'reply').reduce(
    (sum, { inputTokens = 0, outputTokens = 0, cacheReadTokens = 0, cacheWriteTokens = 0 }) => ({
      input: sum.input + inputTokens,
      output: sum.output + outputTokens,
      cacheRead: sum.cacheRead + cacheReadTokens,
      cacheWrite: sum.cacheWrite + cacheWriteTokens,
    }),
    { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  )
const actionsOf = (logs) => logs.filter(({ event }) => event === 'action').length

// A trial that stops still reports the tokens it spent.
const runOne = async (request) => {
  const logs = []
  try {
    return await tryOne(request, logs)
  } catch (error) {
    return { replies: [], problems: [`it stopped: ${error.cause?.message ?? error.message}`], tokens: tokensOf(logs), calls: actionsOf(logs) }
  }
}

const tryOne = async (request, logs) => {
  const s = setup()
  const assistant = makeAssistant({
    model,
    instructions,
    publisher: s.publisher,
    store: s.store,
    siteFiles: s.siteFiles,
    now: () => new Date('2026-12-21T10:00:00Z'),
    log: (entry) => logs.push(entry),
  })

  for (const earlier of request.published ?? []) {
    await s.addOperations({
      id: earlier.id,
      action: 'replace_text',
      args: { page: earlier.page, edits: [{ locale: 'fr', find: earlier.find, replace: earlier.replace }] },
      summary: earlier.id,
    })
    await s.publishNow()
  }
  for (const [index, file] of request.files.entries()) {
    const photoSize = file.type === 'JPEG' || file.type === 'PNG' || file.type === 'WebP' ? Math.round(file.size / 2) : null
    await s.attach({ id: `file${index + 1}`, name: file.name, type: file.type, size: file.size, photoSize, bytes: Buffer.alloc(8) })
  }

  const replies = []
  for (const [index, text] of request.turns.entries()) {
    await s.store.update((state) => ({
      ...state,
      messages: [...state.messages, { id: `user${index + 1}`, from: 'user', text, files: [], failed: false }],
    }))
    const state = await assistant.reply()
    replies.push(state.messages.at(-1).text)
  }

  const { snapshot, files } = await s.publisher.workingCopy()
  const original = originalOf(snapshot)
  const { operations, undoPreview } = await s.store.read()
  const draft = { operations, original, content: new Map([...original, ...files]), undoPreview }
  return { replies, problems: request.expect(draft, replies), tokens: tokensOf(logs), calls: actionsOf(logs) }
}

let failures = 0
const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
for (const request of requests.filter(({ name }) => !only || name.includes(only))) {
  const result = await runOne(request)
  const ok = result.problems.length === 0
  if (!ok) failures += 1
  for (const key of Object.keys(total)) total[key] += result.tokens[key] ?? 0
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${request.name}  (${result.calls} actions, tokens in ${result.tokens.input} out ${result.tokens.output})`)
  for (const reply of result.replies) console.log(`    > ${reply.replace(/\n/g, '\n      ')}`)
  for (const problem of result.problems) console.log(`    ! ${problem}`)
}

console.log(`\n${failures === 0 ? 'All passed' : `${failures} failed`}. Tokens: in ${total.input}, out ${total.output}, cache read ${total.cacheRead}, cache write ${total.cacheWrite}.`)
process.exit(failures === 0 ? 0 : 1)
