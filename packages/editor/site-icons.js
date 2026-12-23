import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// The page shows the public site's own icons. They are read from that package, so that there is
// no second copy to keep in step.
const icons = [
  { name: 'favicon.svg', type: 'image/svg+xml', attrs: { rel: 'icon', type: 'image/svg+xml' } },
  { name: 'favicon.ico', type: 'image/x-icon', attrs: { rel: 'icon', type: 'image/x-icon' } },
  { name: 'apple-touch-icon.png', type: 'image/png', attrs: { rel: 'apple-touch-icon' } },
]

const read = (name) => readFileSync(fileURLToPath(new URL(`../website/public/${name}`, import.meta.url)))

export const siteIcons = () => ({
  name: 'site-icons',

  configureServer(server) {
    for (const { name, type } of icons)
      server.middlewares.use(`/${name}`, (req, res) => {
        res.setHeader('content-type', type)
        res.end(read(name))
      })
  },

  // A missing file throws here, which fails the build instead of shipping a page without icon.
  generateBundle() {
    for (const { name } of icons) this.emitFile({ type: 'asset', fileName: name, source: read(name) })
  },

  // The links are added here and not written in index.html: Vite would process them there and
  // turn the small SVG into a data: address, which the page's security headers block. Running
  // after Vite's own processing keeps the addresses as they are.
  transformIndexHtml: {
    order: 'post',
    handler: () => icons.map(({ name, attrs }) => ({ tag: 'link', attrs: { ...attrs, href: `/${name}` }, injectTo: 'head' })),
  },
})
