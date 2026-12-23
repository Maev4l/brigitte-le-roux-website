import { test, expect } from 'vitest'
import { createServer } from 'vite'
import { createServer as createHttpServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

test('the development server serves and links the icons of the public site', async () => {
  // Without its own HTTP server, so that no fixed port is taken.
  const vite = await createServer({ root, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false } })
  const http = createHttpServer(vite.middlewares)
  try {
    await new Promise((resolve) => http.listen(0, resolve))
    const url = `http://localhost:${http.address().port}`
    for (const [name, type] of [
      ['favicon.svg', 'image/svg+xml'],
      ['favicon.ico', 'image/x-icon'],
      ['apple-touch-icon.png', 'image/png'],
    ]) {
      const res = await fetch(`${url}/${name}`)
      expect(res.headers.get('content-type')).toBe(type)
      expect(Buffer.from(await res.arrayBuffer()).equals(readFileSync(join(root, '../website/public', name)))).toBe(true)
    }
    const html = await vite.transformIndexHtml('/', readFileSync(join(root, 'index.html'), 'utf8'))
    expect(html).toContain('href="/favicon.svg"')
  } finally {
    http.closeAllConnections()
    http.close()
    await vite.close()
  }
}, 30000)
