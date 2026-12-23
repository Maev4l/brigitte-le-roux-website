const TYPES = {
  pdf: { label: 'PDF', contentType: 'application/pdf' },
  jpg: { label: 'JPEG', contentType: 'image/jpeg' },
  jpeg: { label: 'JPEG', contentType: 'image/jpeg' },
  png: { label: 'PNG', contentType: 'image/png' },
  gif: { label: 'GIF', contentType: 'image/gif' },
  webp: { label: 'WebP', contentType: 'image/webp' },
  xls: { label: 'XLS', contentType: 'application/vnd.ms-excel' },
  xlsx: { label: 'XLSX', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  csv: { label: 'CSV', contentType: 'text/csv; charset=utf-8' },
  txt: { label: 'TXT', contentType: 'text/plain; charset=utf-8' },
  r: { label: 'R', contentType: 'text/plain; charset=utf-8' },
  sav: { label: 'SAV', contentType: 'application/octet-stream' },
  spad: { label: 'SPAD', contentType: 'application/octet-stream' },
  zip: { label: 'ZIP', contentType: 'application/zip' },
}

export const typeOf = (name) => {
  const text = String(name)
  const dot = text.lastIndexOf('.')
  if (dot < 0) return null
  const found = TYPES[text.slice(dot + 1).toLowerCase()]
  return found ? { ...found } : null
}

const PICTURES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])

// What a browser can show by itself, and so what gets a preview.
export const isPicture = (name) => PICTURES.has(typeOf(name)?.contentType)

const MARKUP = /^<[a-z!?]/

const decode = (bytes) => {
  const head = Buffer.from(bytes.subarray(0, 2048))
  if (head[0] === 0xff && head[1] === 0xfe) return head.subarray(2).toString('utf16le')
  if (head[0] === 0xfe && head[1] === 0xff) return head.subarray(2, 2 + ((head.length - 2) & ~1)).swap16().toString('utf16le')
  return head.toString('latin1').replace(/\0/g, '').replace(/^\u00ef\u00bb\u00bf/, '')
}

// Content that a browser could run as a page is refused whatever the name says.
const startsLikeMarkup = (firstBytes) => {
  const text = decode(firstBytes).trimStart().toLowerCase()
  if (text.startsWith('<?xml')) return text.includes('<svg') || text.includes('<html')
  return MARKUP.test(text)
}

export const looksRight = (name, firstBytes) => typeOf(name) !== null && !startsLikeMarkup(firstBytes)

export const isJpeg = (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
