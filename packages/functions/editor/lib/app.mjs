import { Hono } from 'hono'
import { routePath } from 'hono/route'
import { bodyOf, registerRoutes } from './http/routes.mjs'

// Every dependency with outside effects is passed in, so tests can use fakes.
export const createApp = (deps) => {
  const app = new Hono()
  app.get('/api/health', (c) => c.json({ ok: true }))

  // Every other route under /api/ needs a session of this pool.
  app.use('/api/*', async (c, next) => {
    if (c.req.path === '/api/health') return next()
    let claims
    try {
      claims = await deps.verify(c.req.header('x-session'))
    } catch (error) {
      return c.json(bodyOf(error, `${c.req.method} ${routePath(c)}`, deps.log), 500)
    }
    if (!claims) return c.json({ code: 'session' }, 401)
    // Routes that act for one account name it from here, never from the request.
    c.set('claims', claims)
    return next()
  })

  registerRoutes(app, deps)
  return app
}
