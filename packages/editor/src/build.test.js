import { test, expect, beforeAll, afterAll } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { states } from './dev/states/index.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const files = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? files(p) : [p]
  })

// One build for all the tests: it is by far the slowest part of this file.
const outDir = join(root, 'node_modules/.cache/build-test')
beforeAll(() => {
  rmSync(outDir, { recursive: true, force: true })
  // A child process, so that the build sees a production environment and not the test one.
  execFileSync(join(root, 'node_modules/.bin/vite'), ['build', '--outDir', outDir, '--emptyOutDir'], {
    cwd: root,
    stdio: 'pipe',
    env: { ...process.env, NODE_ENV: 'production', VITEST: '' },
  })
}, 60000)
afterAll(() => rmSync(outDir, { recursive: true, force: true }))

test('the production build holds no text of the development states', () => {
  const texts = files(outDir)
    .filter((f) => /\.(js|html|css)$/.test(f))
    .map((f) => readFileSync(f, 'utf8'))
    .join('\n')
  expect(texts).toContain('Que voulez-vous changer')
  expect(states.length).toBeGreaterThan(0)
  for (const s of states) {
    expect(texts).not.toContain(s.label)
    // Ids are plain French words that may appear in real text, so only the quoted literal counts.
    // "code" is also the name of the second sign-in step, which the page really uses.
    if (s.id === 'code') continue
    for (const quote of ['"', "'", '`']) expect(texts).not.toContain(`${quote}${s.id}${quote}`)
  }
  const html = readFileSync(join(outDir, 'index.html'), 'utf8')
  expect(html).toContain('noindex')
  expect(html).not.toMatch(/<script(?![^>]*src=)[^>]*>[^<]/)
  expect(html).not.toMatch(/<style|style=/)
})

test('the icons of the public site are files of the build, never data: addresses', () => {
  for (const name of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png'])
    expect(readFileSync(join(outDir, name)).equals(readFileSync(join(root, '../website/public', name)))).toBe(true)
  const html = readFileSync(join(outDir, 'index.html'), 'utf8')
  expect(html).toMatch(/<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg"/)
  expect(html).toMatch(/<link rel="icon" type="image\/x-icon" href="\/favicon\.ico"/)
  expect(html).toMatch(/<link rel="apple-touch-icon" href="\/apple-touch-icon\.png"/)
  expect(html).not.toContain('data:')
})
