export const MiB = 1024 * 1024
const MAX_PARTS = 9000

// Parts of at least `minimum`, or larger so that there are never more than MAX_PARTS.
export const planParts = (size, minimum) => {
  const partSize = Math.max(minimum, Math.ceil(size / MAX_PARTS))
  return { partSize, parts: Math.max(1, Math.ceil(size / partSize)) }
}
