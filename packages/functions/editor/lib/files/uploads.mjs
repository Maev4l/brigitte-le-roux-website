import { randomUUID } from 'node:crypto'
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  PutObjectCommand,
  UploadPartCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { isPreconditionFailure } from '../store/bucket.mjs'
import { cleanName, freeName } from './names.mjs'
import { MiB, planParts } from './parts.mjs'
import { isJpeg, looksRight, typeOf } from './types.mjs'

const UPLOAD_PART_MIN = 16 * MiB
const LINK_SECONDS = 900
// A view link is signed again only this often: the page asks for the state every few seconds,
// and a picture whose address changes is downloaded again, up to 10 MB each time.
const VIEW_WINDOW_SECONDS = 300
const PHOTO_MAX = 1_000_000
const PHOTO_TYPES = ['JPEG', 'PNG', 'WebP']

const failure = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra })
const refused = (reason) => failure('refused', reason, { reason })
const incomplete = () => failure('incomplete', 'the file did not arrive complete')

// What the user knows the file by: the last part of what was sent. macOS sends accented letters as two characters.
const givenName = (name) => Array.from(String(name).split(/[\\/]/).pop().normalize('NFC')).slice(0, 255).join('')

const originalKey = (id) => `files/${id}/original`
const photoKey = (id) => `files/${id}/photo.jpg`

const missingObject = (error) => ['NoSuchKey', 'NotFound'].includes(error?.name)

export const makeUploads = ({ client, bucket, store, siteFiles }) => {
  const find = async (id) => {
    const attachment = (await store.read()).attachments.find((a) => a.id === id)
    if (!attachment) throw failure('unknown', 'no such file')
    return attachment
  }

  const receivedParts = async (attachment) => {
    const found = []
    let marker
    do {
      const out = await client.send(
        new ListPartsCommand({
          Bucket: bucket,
          Key: originalKey(attachment.id),
          UploadId: attachment.uploadId,
          PartNumberMarker: marker,
        }),
      )
      found.push(...(out.Parts ?? []))
      marker = out.IsTruncated ? out.NextPartNumberMarker : undefined
    } while (marker)
    return found
  }

  const head = async (key) => {
    try {
      return await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
    } catch (error) {
      if (missingObject(error)) return null
      throw error
    }
  }

  const firstBytes = async (key, length) => {
    const out = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=0-${length - 1}` }))
    return out.Body.transformToByteArray()
  }

  const checkPhoto = async (id) => {
    const found = await head(photoKey(id))
    if (!found) throw incomplete()
    if (!isJpeg(await firstBytes(photoKey(id), 3)) || found.ContentLength > PHOTO_MAX) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: photoKey(id) }))
      throw refused("La photo réduite n'est pas valide.")
    }
  }

  // A retry after a lost answer: the upload is gone because it did finish.
  const finished = async (attachment) => (await head(originalKey(attachment.id)))?.ContentLength === attachment.size

  // The parts received so far, or null when the upload was already completed.
  const partsOrDone = async (attachment) => {
    try {
      return await receivedParts(attachment)
    } catch (error) {
      if (error?.name === 'NoSuchUpload' && (await finished(attachment))) return null
      throw error
    }
  }

  // The link cannot replace the photo once it is there; the browser must send these headers.
  const photoLink = async (id) => ({
    url: await getSignedUrl(
      client,
      new PutObjectCommand({ Bucket: bucket, Key: photoKey(id), ContentType: 'image/jpeg', IfNoneMatch: '*' }),
      { expiresIn: LINK_SECONDS },
    ),
    headers: { 'Content-Type': 'image/jpeg', 'If-None-Match': '*' },
  })

  const abort = async (attachment) => {
    try {
      await client.send(
        new AbortMultipartUploadCommand({ Bucket: bucket, Key: originalKey(attachment.id), UploadId: attachment.uploadId }),
      )
    } catch (error) {
      if (error?.name !== 'NoSuchUpload') throw error
    }
  }

  // The private objects only: the attached file stays in the list.
  const deleteCopies = async (id) => {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: originalKey(id) }))
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: photoKey(id) }))
  }

  const remove = async (id) => {
    const attachment = (await store.read()).attachments.find((a) => a.id === id)
    if (!attachment) return
    if (attachment.status !== 'ready') await abort(attachment)
    await deleteCopies(id)
    await store.update((state) => ({ ...state, attachments: state.attachments.filter((a) => a.id !== id) }))
  }

  return {
    start: async ({ name, size, photoSize = null }) => {
      const type = typeOf(cleanName(name))
      if (!type) {
        throw refused("Ce type de fichier n'est pas accepté. Formats possibles : PDF, images, tableurs, CSV, TXT, R, SAV, SPAD et ZIP.")
      }
      if (!Number.isSafeInteger(size) || size < 0) throw refused("La taille du fichier n'est pas valide.")
      if (photoSize !== null) {
        if (!PHOTO_TYPES.includes(type.label)) throw refused("Seule une photo JPEG, PNG ou WebP peut remplacer la photo d'accueil.")
        if (!Number.isSafeInteger(photoSize) || photoSize < 0 || photoSize > PHOTO_MAX) {
          throw refused('La photo réduite est trop lourde.')
        }
      }

      const id = randomUUID()
      const { UploadId: uploadId } = await client.send(
        new CreateMultipartUploadCommand({ Bucket: bucket, Key: originalKey(id), ContentType: type.contentType }),
      )
      const onSite = (await siteFiles.list()).map((file) => file.name)
      let chosen
      await store.update((state) => {
        chosen = freeName(name, [...onSite, ...state.attachments.map((a) => a.name)])
        const attachment = { id, given: givenName(name), name: chosen, type: type.label, size, photoSize, uploadId, status: 'uploading' }
        return { ...state, attachments: [...state.attachments, attachment] }
      })

      const { partSize, parts } = planParts(size, UPLOAD_PART_MIN)
      const photo = photoSize === null ? null : await photoLink(id)
      return { id, name: chosen, partSize, parts, photo }
    },

    // A new link for the reduced photo, for an upload resumed after the first one expired.
    photoLink: async (id) => {
      const attachment = await find(id)
      if (attachment.photoSize === null) throw refused("Ce fichier n'a pas de photo réduite.")
      if (attachment.status === 'ready') throw refused('Ce fichier est déjà arrivé en entier.')
      return photoLink(id)
    },

    links: async (id, parts) => {
      const attachment = await find(id)
      const { parts: total } = planParts(attachment.size, UPLOAD_PART_MIN)
      const links = []
      for (const part of parts) {
        if (!Number.isInteger(part) || part < 1 || part > total) throw refused('Morceau de fichier inconnu.')
        const url = await getSignedUrl(
          client,
          new UploadPartCommand({
            Bucket: bucket,
            Key: originalKey(id),
            UploadId: attachment.uploadId,
            PartNumber: part,
          }),
          { expiresIn: LINK_SECONDS },
        )
        links.push({ part, url })
      }
      return links
    },

    missing: async (id) => {
      const attachment = await find(id)
      if (attachment.status === 'ready') return []
      const found = await partsOrDone(attachment)
      if (!found) return []
      const { partSize, parts } = planParts(attachment.size, UPLOAD_PART_MIN)
      const received = new Map(found.map((p) => [p.PartNumber, p.Size]))
      const absent = []
      for (let n = 1; n <= parts; n += 1) {
        const expected = n < parts ? partSize : attachment.size - partSize * (parts - 1)
        if (received.get(n) !== expected) absent.push(n)
      }
      return absent
    },

    complete: async (id) => {
      const attachment = await find(id)
      if (attachment.status === 'ready') return attachment
      if (attachment.photoSize !== null) await checkPhoto(id)

      const parts = await partsOrDone(attachment)

      if (parts) {
        const total = parts.reduce((sum, part) => sum + part.Size, 0)
        const { parts: expectedParts } = planParts(attachment.size, UPLOAD_PART_MIN)
        if (total !== attachment.size || parts.length !== expectedParts) throw incomplete()

        try {
          await client.send(
            new CompleteMultipartUploadCommand({
              Bucket: bucket,
              Key: originalKey(id),
              UploadId: attachment.uploadId,
              IfNoneMatch: '*',
              MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.PartNumber, ETag: p.ETag })) },
            }),
          )
        } catch (error) {
          const mayBeDone = error?.name === 'NoSuchUpload' || isPreconditionFailure(error)
          if (!mayBeDone || !(await finished(attachment))) throw error
        }
      }

      const bytes = attachment.size === 0 ? new Uint8Array() : await firstBytes(originalKey(id), 1024)
      if (!looksRight(attachment.name, bytes)) {
        await remove(id)
        throw refused("Le contenu de ce fichier ne correspond pas à son type, il n'est pas accepté.")
      }
      const ready = { ...attachment, status: 'ready' }
      await store.update((state) => ({
        ...state,
        attachments: state.attachments.map((a) => (a.id === id ? ready : a)),
      }))
      return ready
    },

    remove,
    deleteCopies,

    // A short-lived link to show a private copy in the panel before it is published.
    // It is dated from the start of the window, so it lasts one window longer: whenever it is
    // handed out, the full link duration is still left to load the picture.
    viewLink: (id, variant) => {
      const windowMs = VIEW_WINDOW_SECONDS * 1000
      return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: `files/${id}/${variant}` }), {
        signingDate: new Date(Math.floor(Date.now() / windowMs) * windowMs),
        expiresIn: VIEW_WINDOW_SECONDS + LINK_SECONDS,
      })
    },

    // The private copy that is placed on the site; null once it is gone.
    inspect: async (id, variant) => {
      const key = `files/${id}/${variant}`
      const found = await head(key)
      if (!found) return null
      const bytes = found.ContentLength === 0 ? new Uint8Array() : await firstBytes(key, 1024)
      return { size: found.ContentLength, bytes }
    },
  }
}
