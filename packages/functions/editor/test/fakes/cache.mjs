// In-memory stand-in for makeCache: what was cleared, in order.
export const makeFakeCache = () => {
  const cleared = []
  return {
    cleared,
    clear: async (names) => {
      cleared.push(...names)
    },
  }
}
