import { basename } from 'node:path'

const FIELDS = [
  'event', 'route', 'status', 'action', 'outcome', 'code', 'class', 'place', 'calls', 'ms',
  'inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens',
]

// One JSON line per entry. Anything outside the list, such as a text or a name, is dropped.
export const makeLog = (write = (line) => console.log(line)) => (entry) => {
  write(JSON.stringify(Object.fromEntries(FIELDS.filter((field) => entry[field] !== undefined).map((field) => [field, entry[field]]))))
}

// The class of an error and where it came from. The message may hold text of the user.
export const describeError = (error, route) => {
  const frame = String(error?.stack ?? '').split('\n').find((line) => /^\s+at /.test(line))
  const where = frame?.match(/([^/\\()\s]+:\d+):\d+\)?\s*$/)?.[1]
  return {
    class: error?.constructor?.name ?? typeof error,
    place: [route, where && basename(where)].filter(Boolean).join(' '),
  }
}
