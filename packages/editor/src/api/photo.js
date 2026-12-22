const LONGEST_SIDE = 1200
const MAX_BYTES = 1_000_000
const QUALITIES = [0.85, 0.7, 0.5]

const toBlob = (canvas, quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))

// The function checks this file; the browser makes it so that no image library runs on the server.
export const reducePhoto = async (
  file,
  { decode = (f, options) => createImageBitmap(f, options), makeCanvas = () => document.createElement('canvas') } = {},
) => {
  if (!file.type?.startsWith('image/') || file.type === 'image/gif') return null
  let image
  try {
    image = await decode(file, { imageOrientation: 'from-image' })
  } catch {
    return null
  }
  try {
    const scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height))
    const width = Math.max(1, Math.round(image.width * scale))
    const height = Math.max(1, Math.round(image.height * scale))
    const canvas = makeCanvas()
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    // JPEG has no transparency: a transparent PNG would turn black.
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(image, 0, 0, width, height)
    for (const quality of QUALITIES) {
      const blob = await toBlob(canvas, quality)
      if (blob && blob.size <= MAX_BYTES) return blob
    }
    return null
  } finally {
    image.close?.()
  }
}
