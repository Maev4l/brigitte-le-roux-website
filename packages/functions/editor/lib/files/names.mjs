const LIGATURES = { œ: 'oe', Œ: 'OE', æ: 'ae', Æ: 'AE' }

const clean = (text) =>
  text
    .replace(/[œŒæÆ]/g, (c) => LIGATURES[c])
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/\.{2,}/g, '.')

const trim = (text) => text.replace(/^[-.]+|[-.]+$/g, '')

const split = (name) => {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? [name.slice(0, dot), name.slice(dot + 1)] : [name, '']
}

// Safe in a URL and in a path: no spaces, accents or directories, whatever the browser sent.
export const cleanName = (name) => {
  const base = String(name ?? '').split(/[\\/]/).pop()
  const [stem, extension] = split(base)
  const cleanStem = trim(clean(stem)) || 'fichier'
  const cleanExtension = trim(clean(extension))
  return cleanExtension ? `${cleanStem}.${cleanExtension}` : cleanStem
}

// Whether a file of the user stands for one of the site: what cleaning and capitals change does not count.
export const sameName = (a, b) => cleanName(a).toLowerCase() === cleanName(b).toLowerCase()

// An existing file is never overwritten, and capitals do not tell two names apart.
export const freeName = (name, taken) => {
  const used = new Set([...taken].map((n) => n.toLowerCase()))
  const base = cleanName(name)
  if (!used.has(base.toLowerCase())) return base
  const [stem, extension] = split(base)
  for (let n = 2; ; n += 1) {
    const candidate = extension ? `${stem}-${n}.${extension}` : `${stem}-${n}`
    if (!used.has(candidate.toLowerCase())) return candidate
  }
}
