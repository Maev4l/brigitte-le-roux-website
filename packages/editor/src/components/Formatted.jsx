import { SITE_URL } from './Header.jsx'

// The assistant's text is untrusted: it is built as elements, never as HTML.
const INLINE = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*|\*(.+?)\*|(?<![\p{L}\p{N}])_([^_]+)_(?![\p{L}\p{N}])/u

const safeHref = (url) => {
  if (/^https?:\/\//i.test(url)) return url
  if (url.startsWith('/') && !url.startsWith('//')) return SITE_URL.replace(/\/$/, '') + url
  return null
}

const inline = (text, key = '') => {
  const out = []
  let rest = text
  let i = 0
  while (rest) {
    const m = INLINE.exec(rest)
    if (!m) {
      out.push(rest)
      break
    }
    if (m.index > 0) out.push(rest.slice(0, m.index))
    const k = `${key}${i++}`
    if (m[1] !== undefined) {
      const href = safeHref(m[2])
      out.push(
        href ? (
          <a key={k} href={href} target="_blank" rel="noopener">{inline(m[1], k)}</a>
        ) : (
          m[1]
        ),
      )
    } else if (m[3] !== undefined) out.push(<strong key={k}>{inline(m[3], k)}</strong>)
    else out.push(<em key={k}>{inline(m[4] ?? m[5], k)}</em>)
    rest = rest.slice(m.index + m[0].length)
  }
  return out
}

const BULLET = /^[-*] /
const NUMBER = /^\d+[.)] /

// The same parse as `inline`, flattened to text for screen readers.
const flat = (text) => {
  let out = ''
  let rest = text
  while (rest) {
    const m = INLINE.exec(rest)
    if (!m) return out + rest
    out += rest.slice(0, m.index) + flat(m[1] ?? m[3] ?? m[4] ?? m[5])
    rest = rest.slice(m.index + m[0].length)
  }
  return out
}

export const plainText = (text) =>
  text
    .split(/\n{2,}/)
    .map((b) => b.split('\n').map((l) => flat(l.replace(BULLET, '').replace(NUMBER, ''))).join(' '))
    .filter((b) => b.trim() !== '')
    .join('\n')

const kindOf = (l) => (BULLET.test(l) ? 'ul' : NUMBER.test(l) ? 'ol' : 'p')

const runs = (lines) => {
  const out = []
  for (const l of lines) {
    const kind = kindOf(l)
    if (out.at(-1)?.kind === kind) out.at(-1).lines.push(l)
    else out.push({ kind, lines: [l] })
  }
  return out
}

export const Formatted = ({ text }) =>
  text
    .split(/\n{2,}/)
    .filter((b) => b.trim() !== '')
    .flatMap((block, i) =>
      runs(block.split('\n')).map(({ kind: List, lines }, r) => {
        const key = `${i}-${r}`
        if (List === 'p') {
          return (
            <p key={key}>
              {lines.flatMap((l, j) => (j ? [<br key={`b${j}`} />, ...inline(l, `${j}-`)] : inline(l, `${j}-`)))}
            </p>
          )
        }
        const marker = List === 'ul' ? BULLET : NUMBER
        return <List key={key}>{lines.map((l, j) => <li key={j}>{inline(l.replace(marker, ''))}</li>)}</List>
      }),
    )
