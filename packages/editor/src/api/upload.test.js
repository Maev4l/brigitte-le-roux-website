import { test, expect, vi } from 'vitest'
import { upload } from './upload.js'

const MB = 1024 * 1024
const file = (size, name = 'a.pdf', type = 'application/pdf') => {
  const f = new File(['x'], name, { type })
  Object.defineProperty(f, 'size', { value: size })
  f.slice = (from, to) => new Blob([new Uint8Array(Math.min(to, size) - from)])
  return f
}
const ok = () => new Response(null, { status: 200 })
const PHOTO_HEADERS = { 'Content-Type': 'image/jpeg', 'If-None-Match': '*' }

const makeFake = ({ parts = 6, partSize = 16 * MB, photo = null } = {}) => {
  const log = { sent: [], links: [], active: 0, maxActive: 0 }
  const api = {
    startFile: vi.fn(async () => ({ id: 'f1', name: 'a.pdf', partSize, parts, photo })),
    fileLinks: vi.fn(async (id, wanted, options = {}) => {
      log.links.push(wanted)
      const links = wanted.map((part) => ({ part, url: `https://s3/${part}?v=${log.links.length}` }))
      return options.photo ? { links, photo: { url: 'https://s3/photo?fresh', headers: PHOTO_HEADERS } } : { links }
    }),
    fileMissing: vi.fn(async () => ({ parts: [] })),
    completeFile: vi.fn(async () => ({ version: 'v', attachments: [] })),
    deleteFile: vi.fn(async () => ({})),
  }
  return { api, log }
}

test('sends 4 parts at a time, reports progress, then completes', async () => {
  const { api, log } = makeFake()
  const release = []
  const put = vi.fn(() => {
    log.active += 1
    log.maxActive = Math.max(log.maxActive, log.active)
    return new Promise((resolve) =>
      release.push(() => {
        log.active -= 1
        resolve(ok())
      }),
    )
  })
  const progress = []
  const done = upload({ api, file: file(96 * MB), onProgress: (p) => progress.push(p), put })
  await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(4))
  expect(log.maxActive).toBe(4)
  while (release.length || put.mock.calls.length < 6) {
    release.shift()?.()
    await new Promise((r) => setTimeout(r, 0))
  }
  await done
  expect(log.maxActive).toBe(4)
  expect(api.completeFile).toHaveBeenCalledWith('f1')
  expect(progress.at(-1)).toBeCloseTo(100)
  expect(progress[0]).toBeLessThan(progress.at(-1))
})

test('an expired link (403) is replaced and the part sent again', async () => {
  const { api, log } = makeFake({ parts: 1 })
  const put = vi.fn().mockResolvedValueOnce(new Response(null, { status: 403 })).mockResolvedValue(ok())
  await upload({ api, file: file(5 * MB), onProgress() {}, put })
  expect(put).toHaveBeenCalledTimes(2)
  expect(log.links).toEqual([[1], [1]])
  expect(put.mock.calls[0][0]).not.toBe(put.mock.calls[1][0])
  expect(api.completeFile).toHaveBeenCalled()
})

test('after a cut, missing is asked and only those parts are sent', async () => {
  const { api } = makeFake({ parts: 4 })
  const sent = []
  let cutOnce = true
  const put = vi.fn(async (url) => {
    const part = Number(url.match(/s3\/(\d+)/)[1])
    if (part === 3 && cutOnce) {
      cutOnce = false
      throw new TypeError('Failed to fetch')
    }
    sent.push(part)
    return ok()
  })
  api.fileMissing.mockResolvedValueOnce({ parts: [3] })
  await upload({ api, file: file(64 * MB), onProgress() {}, put })
  expect(api.fileMissing).toHaveBeenCalledWith('f1')
  expect(sent.filter((p) => p === 3)).toHaveLength(1)
  expect(sent.sort()).toEqual([1, 2, 3, 4])
  expect(api.completeFile).toHaveBeenCalled()
})

test('a file that keeps being cut ends with a cut error that carries the id, and can be resumed', async () => {
  const { api } = makeFake({ parts: 2 })
  const bad = vi.fn(async () => {
    throw new TypeError('Failed to fetch')
  })
  api.fileMissing.mockResolvedValue({ parts: [1, 2] })
  const error = await upload({ api, file: file(20 * MB), onProgress() {}, put: bad }).catch((e) => e)
  expect(error).toMatchObject({ code: 'cut', id: 'f1' })
  api.fileMissing.mockResolvedValue({ parts: [2] })
  const put = vi.fn(async () => ok())
  await upload({ api, file: file(20 * MB), onProgress() {}, put, resume: error.resume })
  expect(api.startFile).toHaveBeenCalledTimes(1)
  expect(put).toHaveBeenCalledTimes(1)
  expect(api.completeFile).toHaveBeenCalledWith('f1')
})

test('removing a file stops it (UI-7)', async () => {
  const { api } = makeFake({ parts: 4 })
  const controller = new AbortController()
  const put = vi.fn((_url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')))))
  const done = upload({ api, file: file(64 * MB), onProgress() {}, put, signal: controller.signal })
  await vi.waitFor(() => expect(put).toHaveBeenCalled())
  controller.abort()
  await expect(done).rejects.toMatchObject({ code: 'aborted' })
  expect(api.completeFile).not.toHaveBeenCalled()
  expect(api.fileMissing).not.toHaveBeenCalled()
})

test('an image is sent with its reduced photo first', async () => {
  const blob = new Blob(['j'], { type: 'image/jpeg' })
  const { api } = makeFake({ parts: 1, photo: { url: 'https://s3/photo', headers: PHOTO_HEADERS } })
  const put = vi.fn(async () => ok())
  const reduce = vi.fn(async () => blob)
  await upload({ api, file: file(MB, 'a.png', 'image/png'), onProgress() {}, put, reduce })
  expect(api.startFile).toHaveBeenCalledWith({ name: 'a.png', size: MB, photoSize: blob.size })
  expect(put.mock.calls[0][0]).toBe('https://s3/photo')
  expect(put.mock.calls[0][1].body).toBe(blob)
  expect(put.mock.calls[0][1].headers).toEqual(PHOTO_HEADERS)
  expect(put.mock.calls[1][1].headers).toBeUndefined()
})

test('a photo already there from an earlier send (412) counts as sent', async () => {
  const blob = new Blob(['j'], { type: 'image/jpeg' })
  const { api } = makeFake({ parts: 1, photo: { url: 'https://s3/photo', headers: PHOTO_HEADERS } })
  const put = vi.fn(async (url) => new Response(null, { status: url === 'https://s3/photo' ? 412 : 200 }))
  await upload({ api, file: file(MB, 'a.png', 'image/png'), onProgress() {}, put, reduce: async () => blob })
  expect(put).toHaveBeenCalledTimes(2)
  expect(api.completeFile).toHaveBeenCalledWith('f1')
})

test('a refusal of the function is passed on', async () => {
  const { api } = makeFake()
  api.startFile.mockRejectedValue({ code: 'refused', reason: 'Non.' })
  await expect(upload({ api, file: file(5), onProgress() {}, put: vi.fn() })).rejects.toMatchObject({ code: 'refused', reason: 'Non.' })
})

test('the id is reported as soon as the upload is started', async () => {
  const { api } = makeFake({ parts: 1 })
  const onStarted = vi.fn()
  const put = vi.fn(async () => {
    expect(onStarted).toHaveBeenCalledWith('f1')
    return ok()
  })
  await upload({ api, file: file(MB), onProgress() {}, onStarted, put })
  expect(put).toHaveBeenCalled()
})

test('a photo that could not be sent is sent again on resume, before the parts', async () => {
  const blob = new Blob(['j'], { type: 'image/jpeg' })
  const { api } = makeFake({ parts: 1, photo: { url: 'https://s3/photo', headers: PHOTO_HEADERS } })
  const reduce = vi.fn(async () => blob)
  const bad = vi.fn(async () => {
    throw new TypeError('Failed to fetch')
  })
  const error = await upload({ api, file: file(MB, 'a.png', 'image/png'), onProgress() {}, put: bad, reduce }).catch((e) => e)
  expect(error).toMatchObject({ code: 'cut', id: 'f1' })
  api.fileMissing.mockResolvedValue({ parts: [1] })
  const put = vi.fn(async () => ok())
  await upload({ api, file: file(MB, 'a.png', 'image/png'), onProgress() {}, put, reduce, resume: error.resume })
  expect(api.fileLinks).toHaveBeenCalledWith('f1', [], { photo: true })
  expect(put.mock.calls[0][0]).toBe('https://s3/photo?fresh')
  expect(put.mock.calls[0][1].body).toBe(blob)
  expect(put.mock.calls[0][1].headers).toEqual(PHOTO_HEADERS)
  expect(put).toHaveBeenCalledTimes(2)
  expect(api.completeFile).toHaveBeenCalledWith('f1')
})

test('a failing call of the function after the start becomes a cut that can be resumed', async () => {
  const { api } = makeFake({ parts: 1 })
  api.completeFile.mockRejectedValueOnce(Object.assign(new Error('network'), { code: 'network' }))
  const error = await upload({ api, file: file(MB), onProgress() {}, put: vi.fn(async () => ok()) }).catch((e) => e)
  expect(error).toMatchObject({ code: 'cut', id: 'f1' })
  expect(error.resume).toMatchObject({ id: 'f1' })
  const other = makeFake({ parts: 1 })
  other.api.fileLinks.mockRejectedValueOnce(Object.assign(new Error('network'), { code: 'network' }))
  await expect(upload({ api: other.api, file: file(MB), onProgress() {}, put: vi.fn() })).rejects.toMatchObject({ code: 'cut', id: 'f1' })
})

test('a session or a refusal after the start is passed on as it is', async () => {
  const { api } = makeFake({ parts: 1 })
  api.fileLinks.mockRejectedValue(Object.assign(new Error('session'), { code: 'session' }))
  await expect(upload({ api, file: file(MB), onProgress() {}, put: vi.fn() })).rejects.toMatchObject({ code: 'session' })
})

test('a session that ends after the start carries the id and the resume info', async () => {
  const { api } = makeFake({ parts: 1 })
  api.fileLinks.mockRejectedValue(Object.assign(new Error('session'), { code: 'session' }))
  await expect(upload({ api, file: file(MB), onProgress() {}, put: vi.fn() })).rejects.toMatchObject({
    code: 'session',
    id: 'f1',
    resume: { id: 'f1', partSize: 16 * MB, parts: 1 },
  })
})

test('when one worker throws, the others stop sending', async () => {
  const { api } = makeFake({ parts: 8 })
  api.fileLinks.mockImplementation(async (_id, [part]) => {
    if (part === 1) throw Object.assign(new Error('network'), { code: 'network' })
    return { links: [{ part, url: `https://s3/${part}` }] }
  })
  const signals = []
  const put = vi.fn((_url, init) => {
    signals.push(init.signal)
    return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))))
  })
  await expect(upload({ api, file: file(128 * MB), onProgress() {}, put })).rejects.toMatchObject({ code: 'cut', id: 'f1' })
  expect(signals.length).toBeGreaterThan(0)
  expect(signals.every((s) => s.aborted)).toBe(true)
})

test('a resume whose fresh photo link is refused stops the upload for good', async () => {
  const blob = new Blob(['j'], { type: 'image/jpeg' })
  const { api } = makeFake({ parts: 1 })
  api.fileLinks.mockRejectedValueOnce({ code: 'refused', reason: "Ce fichier n'a pas de photo réduite." })
  const resume = { id: 'f1', partSize: 16 * MB, parts: 1, photo: { url: 'https://s3/photo', headers: PHOTO_HEADERS, body: blob } }
  const put = vi.fn(async () => ok())
  const error = await upload({ api, file: file(MB, 'a.png', 'image/png'), onProgress() {}, put, resume }).catch((e) => e)
  expect(error).toMatchObject({ code: 'expired', id: 'f1' })
  expect(error.resume).toBeUndefined()
  expect(put).not.toHaveBeenCalled()
  expect(api.completeFile).not.toHaveBeenCalled()
})

test('a photo link that S3 refuses (403) stops the upload for good', async () => {
  const blob = new Blob(['j'], { type: 'image/jpeg' })
  const { api } = makeFake({ parts: 1, photo: { url: 'https://s3/photo', headers: PHOTO_HEADERS } })
  const put = vi.fn(async () => new Response(null, { status: 403 }))
  const error = await upload({ api, file: file(MB, 'a.png', 'image/png'), onProgress() {}, put, reduce: async () => blob }).catch((e) => e)
  expect(error).toMatchObject({ code: 'expired', id: 'f1' })
  expect(api.completeFile).not.toHaveBeenCalled()
})
