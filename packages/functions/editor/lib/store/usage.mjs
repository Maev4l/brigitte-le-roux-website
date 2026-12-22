import { retryOnConflict, writeCondition } from './bucket.mjs'

const KEY = 'usage.json'

const parisDay = (date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)

// Counts messages per Paris calendar day. Returns false once the limit is reached.
export const makeUsage = ({ bucket, now, limit }) => ({
  reached: async () => {
    const found = await bucket.getJson(KEY)
    return found?.value.day === parisDay(now()) && found.value.count >= limit
  },
  take: () =>
    retryOnConflict(async () => {
      const found = await bucket.getJson(KEY)
      const day = parisDay(now())
      const count = found?.value.day === day ? found.value.count : 0
      if (count >= limit) return false
      await bucket.putJson(KEY, { day, count: count + 1 }, writeCondition(found))
      return true
    }),
})
