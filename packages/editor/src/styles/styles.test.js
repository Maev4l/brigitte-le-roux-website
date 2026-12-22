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
  const rule = (selector) =>
    [...layout.matchAll(/([^{}]+){([^}]*)}/g)]
      .filter((m) => m[1].split(',').some((s) => s.trim() === selector))
      .map((m) => m[2])
      .join(';')
  for (const selector of ['.said', '.turn p', '.file > span']) {
    expect(rule(selector), selector).toMatch(/overflow-wrap\s*:\s*anywhere/)
  }
  expect(rule('.file > span'), '.file > span').toMatch(/min-width\s*:\s*0/)
})

test('the sign-in styles are in their own file, and a long key wraps', () => {
  const css = readFileSync(join(here, 'sign-in.css'), 'utf8')
  expect(css).toMatch(/\.login\s*{/)
  expect(css).toMatch(/\.key\s*{[^}]*overflow-wrap\s*:\s*anywhere/)
  expect(readFileSync(join(here, 'layout.css'), 'utf8')).not.toMatch(/\.login\s*{/)
})

test('changes do not rely on colour alone and use the public site font', () => {
  const panel = readFileSync(join(here, 'panel.css'), 'utf8')
  const rule = (sel) => panel.match(new RegExp(`(?:^|\\n)${sel.replace(/[.]/g, '\\.')}\\s*{([^}]*)}`))[1]
  expect(rule('ins')).toMatch(/border-bottom|text-decoration:\s*underline/)
  expect(rule('.chg p')).toContain('var(--font-display)')
})

test('on narrow screens the panel foot stays in view', () => {
  const layout = readFileSync(join(here, 'layout.css'), 'utf8')
  const narrow = layout.slice(layout.indexOf('@media (max-width: 899px)'))
  expect(narrow).toMatch(/\.panel \.foot\s*{[^}]*position:\s*sticky/)
})
