// What the Enter key does in the message box. The first value is the default.
export const ENTER_VALUES = ['newline', 'send']

// One file per account, outside the conversation: starting again and the daily clean-up leave it alone.
const keyOf = (account) => `settings/${account}.json`

export const makeSettings = ({ bucket }) => ({
  read: async (account) => {
    const enter = (await bucket.getJson(keyOf(account)))?.value?.enter
    return { enter: ENTER_VALUES.includes(enter) ? enter : ENTER_VALUES[0] }
  },

  // A plain write: there is nothing to merge, so the last choice wins.
  write: async (account, { enter }) => {
    await bucket.putJson(keyOf(account), { enter })
    return { enter }
  },
})
