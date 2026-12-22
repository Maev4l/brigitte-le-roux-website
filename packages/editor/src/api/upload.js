import { reducePhoto } from './photo.js'

const AT_A_TIME = 4
const RETRIES = 3
const EXPIRED_RETRIES = 2

const fail = (code, extra = {}) => Object.assign(new Error(code), { code, ...extra })

const defaultPut = (url, init) => fetch(url, { method: 'PUT', ...init })

// Errors that say what to do next reach the caller as they are; any other one after the start is a cut.
const PASSED_ON = ['session', 'refused', 'aborted', 'cut', 'expired']

// Sends the file straight to storage in parts; the function only signs the links.
export const upload = async ({ api, file, onProgress, onStarted, signal, put = defaultPut, reduce = reducePhoto, resume = null }) => {
  const stop = new AbortController()
  if (signal?.aborted) stop.abort()
  signal?.addEventListener('abort', () => stop.abort())
  const check = () => {
    if (stop.signal.aborted) throw fail('aborted')
  }
  const send = async (url, body, headers) => {
    check()
    try {
      return await put(url, headers ? { body, headers, signal: stop.signal } : { body, signal: stop.signal })
    } catch (error) {
      if (stop.signal.aborted || error?.name === 'AbortError') throw fail('aborted')
      return null
    }
  }

  let info = resume
  if (!info) {
    const photo = await reduce(file)
    check()
    const started = await api.startFile({ name: file.name, size: file.size, photoSize: photo ? photo.size : null })
    info = { id: started.id, partSize: started.partSize, parts: started.parts, photo: photo && started.photo?.url ? { ...started.photo, body: photo } : null }
    onStarted?.(info.id)
  }
  const { id, partSize, parts } = info
  const range = (part) => [(part - 1) * partSize, Math.min(part * partSize, file.size)]
  const length = (part) => range(part)[1] - range(part)[0]

  try {
    if (info.photo) {
      if (resume) {
        // The link from the start may have expired: a resume asks for a fresh one.
        const fresh = await api.fileLinks(id, [], { photo: true }).catch((error) => {
          throw error?.code === 'refused' ? fail('expired', { id }) : error
        })
        info.photo = { ...fresh.photo, body: info.photo.body }
      }
      // The headers are part of the signature: they must be sent exactly as given.
      const response = await send(info.photo.url, info.photo.body, info.photo.headers)
      // Without a link that works, only a new upload can send the photo.
      if (response?.status === 403) throw fail('expired', { id })
      // 412: the photo is already there, from an earlier send whose answer was lost.
      if (!response?.ok && response?.status !== 412) throw fail('cut', { id, resume: info })
      info.photo = null
    }

    let pending = resume ? (await api.fileMissing(id)).parts : Array.from({ length: parts }, (_, i) => i + 1)
    let sent = file.size - pending.reduce((n, p) => n + length(p), 0)
    const report = () => onProgress(file.size ? (sent / file.size) * 100 : 100)

    const sendPart = async (part) => {
      for (let attempt = 0; attempt <= EXPIRED_RETRIES; attempt += 1) {
        check()
        const { links } = await api.fileLinks(id, [part])
        const response = await send(links[0].url, file.slice(...range(part)))
        if (response?.ok) {
          sent += length(part)
          report()
          return true
        }
        if (response?.status !== 403) return false
      }
      return false
    }

    for (let round = 0; pending.length; round += 1) {
      const queue = [...pending]
      let failed = 0
      await Promise.all(
        Array.from({ length: Math.min(AT_A_TIME, queue.length) }, async () => {
          try {
            while (queue.length) {
              if (!(await sendPart(queue.shift()))) failed += 1
            }
          } catch (error) {
            stop.abort()
            throw error
          }
        }),
      )
      if (!failed) break
      pending = (await api.fileMissing(id)).parts
      sent = file.size - pending.reduce((n, p) => n + length(p), 0)
      if (pending.length && round >= RETRIES) throw fail('cut', { id, resume: info })
    }
    check()
    return await api.completeFile(id)
  } catch (error) {
    if (error?.code === 'session') throw Object.assign(error, { id, resume: info })
    if (PASSED_ON.includes(error?.code)) throw error
    throw fail('cut', { id, resume: info })
  }
}
