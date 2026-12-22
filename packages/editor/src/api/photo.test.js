import { test, expect, vi } from 'vitest'
import { reducePhoto } from './photo.js'

const fakeCanvas = (size = 100) => {
  const calls = []
  const ctx = { fillStyle: null, fillRect: (...a) => calls.push(['fillRect', ctx.fillStyle, ...a]), drawImage: (...a) => calls.push(['drawImage', ...a]) }
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ctx,
    toBlob: (cb, type, quality) => {
      canvas.encoded = { type, quality }
      cb(new Blob([new Uint8Array(size)], { type }))
    },
  }
  return { canvas, calls }
}
const image = (width, height) => ({ width, height, close: vi.fn() })

test('gives a JPEG of at most 1200 px on the longest side, on white, turned as the camera held it', async () => {
  const { canvas, calls } = fakeCanvas()
  const decode = vi.fn(async () => image(4000, 3000))
  const blob = await reducePhoto(new File(['x'], 'a.png', { type: 'image/png' }), { decode, makeCanvas: () => canvas })
  expect(decode.mock.calls[0][1]).toEqual({ imageOrientation: 'from-image' })
  expect([canvas.width, canvas.height]).toEqual([1200, 900])
  expect(calls[0]).toEqual(['fillRect', '#ffffff', 0, 0, 1200, 900])
  expect(calls[1].slice(-4)).toEqual([0, 0, 1200, 900])
  expect(canvas.encoded.type).toBe('image/jpeg')
  expect(blob.type).toBe('image/jpeg')
})

test('a small image is not enlarged', async () => {
  const { canvas } = fakeCanvas()
  await reducePhoto(new File(['x'], 'a.jpg', { type: 'image/jpeg' }), { decode: async () => image(800, 600), makeCanvas: () => canvas })
  expect([canvas.width, canvas.height]).toEqual([800, 600])
})

test('null for a file that is not an image, for a GIF, and for an image the browser cannot read', async () => {
  const decode = vi.fn(async () => {
    throw new Error('bad')
  })
  expect(await reducePhoto(new File(['x'], 'a.pdf', { type: 'application/pdf' }), { decode })).toBeNull()
  expect(await reducePhoto(new File(['x'], 'a.gif', { type: 'image/gif' }), { decode })).toBeNull()
  expect(decode).not.toHaveBeenCalled()
  expect(await reducePhoto(new File(['x'], 'a.jpg', { type: 'image/jpeg' }), { decode })).toBeNull()
})
