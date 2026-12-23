import { test, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const srcDir = join(here, '..')
const siteTheme = readFileSync(join(here, '../../../website/src/styles/theme.css'), 'utf8')
const editorTheme = readFileSync(join(here, 'theme.css'), 'utf8')

const cssFiles = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? cssFiles(p) : p.endsWith('.css') ? [p] : []
  })

const variables = (css) => {
  const root = css.match(/:root\s*{([^}]*)}/)[1]
  return Object.fromEntries([...root.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
}

const luminance = (hex) => {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// One reading of a style sheet for every test. Comments go first: they may hold braces or commas.
const rulesIn = (css) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+){([^{}]*)}/g)]
    .map((m) => ({ selectors: m[1].split(',').map((s) => s.trim()), body: m[2] }))
const rulesOf = (file) => rulesIn(readFileSync(join(here, file), 'utf8'))
// Everything the sheet declares for exactly this selector, over all its rules.
const declaredIn = (css, selector) =>
  rulesIn(css).filter((r) => r.selectors.includes(selector)).map((r) => r.body).join(';')
const declared = (file, selector) => declaredIn(readFileSync(join(here, file), 'utf8'), selector)

test('the colours are those of the public site', () => {
  const site = variables(siteTheme)
  const editor = variables(editorTheme)
  for (const name of ['bg', 'text', 'text-muted', 'border', 'accent']) {
    expect(editor[name], name).toBe(site[name])
  }
})

test('every pair of text and background used has a contrast of at least 4.5', () => {
  const v = variables(editorTheme)
  const pairs = [
    ['text', 'bg'],
    ['text-muted', 'bg'],
    ['text-muted', 'paper'],
    ['text', 'paper'],
    ['text', 'white'],
    ['placeholder', 'white'],
    ['white', 'text'],
    ['white', 'accent'],
    ['white', 'accent-dark'],
    ['accent-dark', 'bg'],
    ['accent-dark', 'paper'],
    ['text', 'ins'],
    ['ok', 'paper'],
  ]
  const colour = (n) => (n === 'white' ? '#ffffff' : v[n])
  for (const [fg, bg] of pairs) {
    expect(v[fg] || fg === 'white', fg).toBeTruthy()
    expect(contrast(colour(fg), colour(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
  }
})

test('no font-size is under 16px and the body is 18px', () => {
  for (const file of cssFiles(srcDir)) {
    const css = readFileSync(file, 'utf8')
    for (const m of css.matchAll(/font-size\s*:\s*([\d.]+)(px|rem|em)/g)) {
      const px = m[2] === 'px' ? Number(m[1]) : Number(m[1]) * 16
      expect(px, `${file}: ${m[0]}`).toBeGreaterThanOrEqual(16)
    }
    for (const m of css.matchAll(/font:\s*[^;]*?([\d.]+)px/g)) {
      expect(Number(m[1]), `${file}: ${m[0]}`).toBeGreaterThanOrEqual(16)
    }
  }
  const layout = readFileSync(join(here, 'layout.css'), 'utf8')
  expect(layout).toMatch(/body\s*{[^}]*font-size\s*:\s*18px/)
})

test('buttons and inputs are at least 48px high', () => {
  const layout = readFileSync(join(here, 'layout.css'), 'utf8')
  for (const selector of ['\\.btn', 'input', '\\.link']) {
    const m = layout.match(new RegExp(`(?:^|[\\s,}])${selector}[^{]*{[^}]*min-height\\s*:\\s*(\\d+)px`, 'm'))
    expect(m, selector).not.toBeNull()
    expect(Number(m[1]), selector).toBeGreaterThanOrEqual(48)
  }
})

test('the page loads the public site fonts and has a mobile layout below 900px', () => {
  expect(editorTheme).toContain('website/public/fonts/fraunces-variable.woff2')
  expect(editorTheme).toContain('website/public/fonts/bricolage-grotesque-variable.woff2')
  expect(readFileSync(join(here, 'layout.css'), 'utf8')).toMatch(/max-width:\s*899px/)
})

test('a long link or file name wraps instead of scrolling sideways', () => {
  const layout = ['layout.css', 'conversation.css'].map((f) => readFileSync(join(here, f), 'utf8')).join('\n')
  for (const selector of ['.said', '.turn p', '.file > span']) {
    expect(declaredIn(layout, selector), selector).toMatch(/overflow-wrap\s*:\s*anywhere/)
  }
  expect(declaredIn(layout, '.file > span'), '.file > span').toMatch(/min-width\s*:\s*0/)
})

test('the sign-in styles are in their own file, and a long key wraps', () => {
  const css = readFileSync(join(here, 'sign-in.css'), 'utf8')
  expect(css).toMatch(/\.login\s*{/)
  expect(css).toMatch(/\.key\s*{[^}]*overflow-wrap\s*:\s*anywhere/)
  expect(readFileSync(join(here, 'layout.css'), 'utf8')).not.toMatch(/\.login\s*{/)
})

test('changes do not rely on colour alone and use the public site font', () => {
  const block = readFileSync(join(here, 'block.css'), 'utf8')
  const rule = (sel) => block.match(new RegExp(`(?:^|\\n)${sel.replace(/[.]/g, '\\.')}\\s*{([^}]*)}`))[1]
  expect(rule('ins')).toMatch(/border-bottom|text-decoration:\s*underline/)
  expect(rule('.chg p')).toContain('var(--font-display)')
})

test('nothing sticks over the conversation, and the block has no scroll of its own', () => {
  for (const file of cssFiles(here)) {
    expect(readFileSync(file, 'utf8'), file).not.toMatch(/position\s*:\s*(sticky|fixed)/)
  }
  expect(readFileSync(join(here, 'block.css'), 'utf8')).not.toMatch(/overflow(-[xy])?\s*:\s*(auto|scroll)/)
})

test('the languages of a page are side by side only when there is room', () => {
  const block = readFileSync(join(here, 'block.css'), 'utf8')
  expect(block).toMatch(/\.langs\s*{[^}]*grid-template-columns:\s*repeat\(auto-fit, minmax\(min\(380px, 100%\), 1fr\)\)/)
})

test('notices and the sentences of the block stop at 75 characters', () => {
  expect(declared('conversation.css', '.notice')).toMatch(/max-width:\s*75ch/)
  expect(declared('block.css', '.block p')).toMatch(/max-width:\s*75ch/)
  // A rule for a notice directly in the list matches nothing: the list holds only its column.
  expect(declared('conversation.css', '.log > .notice')).toBe('')
})

test('the label of a turn sits close to it, and a block under its label keeps its space', () => {
  // ".turn p" would win over a plain ".who".
  expect(declared('layout.css', '.turn > .who')).toMatch(/margin:\s*0 0 4px/)
  expect(declared('block.css', '.changes > .who + .block')).toMatch(/margin-top:\s*18px/)
})

// The hidden words of the changes are absolutely placed: without a positioned scroll area they
// escape it and make the whole page as tall as the conversation.
test('the scroll area holds what is absolutely placed inside it', () => {
  const layout = readFileSync(join(here, 'layout.css'), 'utf8')
  expect(layout).toMatch(/^\.log\s*{[^}]*position\s*:\s*relative/m)
})

// Where scroll bars take space, only the same gutter on both keeps their edges on one line.
test('the message box under a conversation keeps the same gutter as the scroll area, on wide screens only', () => {
  const layout = readFileSync(join(here, 'layout.css'), 'utf8')
  const [wide, narrow] = layout.split(/@media \(max-width:\s*899px\)\s*{/)
  const under = '.talk:not(.home) .compose'
  const gutter = /scrollbar-gutter:\s*stable both-edges/
  expect(declaredIn(wide, '.log')).toMatch(gutter)
  expect(declaredIn(wide, under)).toMatch(gutter)
  // A gutter only exists on a box that is not "overflow: visible".
  expect(declaredIn(wide, under)).toMatch(/overflow:\s*hidden/)
  // That also lets a flex item shrink below its content, which would cut the buttons.
  expect(declaredIn(wide, under)).toMatch(/flex-shrink:\s*0/)
  expect(declaredIn(wide, '.compose')).not.toMatch(gutter)
  expect(declaredIn(narrow, under)).toMatch(/overflow:\s*visible/)
})

test('the message box is always the same height, scrolls inside and cannot be resized', () => {
  const box = declared('layout.css', '.compose textarea')
  expect(box).toMatch(/(^|[;\s])height:\s*116px/)
  expect(box).toMatch(/resize:\s*none/)
  expect(box).toMatch(/overflow:\s*auto/)
  // Neither the home screen nor a narrow window may let it take another height.
  for (const rule of rulesOf('layout.css').filter((r) => r.selectors.some((s) => s.endsWith('textarea')))) {
    expect(rule.body, rule.selectors.join()).not.toMatch(/(min|max)-height/)
  }
})

test('the two buttons are stacked beside the box, and in a row under it at home and on a narrow window', () => {
  const [wide, narrow] = readFileSync(join(here, 'layout.css'), 'utf8').split(/@media \(max-width:\s*899px\)\s*{/)
  expect(declaredIn(wide, '.compose > div')).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) auto/)
  expect(declaredIn(wide, '.compose > div')).toMatch(/column-gap:\s*12px/)
  expect(declaredIn(wide, '.side')).toMatch(/flex-direction:\s*column/)
  expect(declaredIn(wide, '.side')).toMatch(/gap:\s*8px/)
  for (const [css, scope] of [[wide, '.home '], [narrow, '']]) {
    expect(declaredIn(css, `${scope}.side`), `${scope}.side`).toMatch(/flex-direction:\s*row/)
    expect(declaredIn(css, `${scope}.side`), `${scope}.side`).toMatch(/grid-column:\s*1 \/ -1/)
    expect(declaredIn(css, `${scope}.compose textarea`), `${scope}textarea`).toMatch(/grid-column:\s*1 \/ -1/)
  }
})
