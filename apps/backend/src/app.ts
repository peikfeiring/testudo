import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { auth, sessionUser } from './auth.ts'
import { env } from './env.ts'
import { extension } from './extension.ts'
import { groupRoutes } from './groups.ts'
import { ingest } from './ingest.ts'

export const app = new Hono()
  .get('/api/health', (c) => c.json({ ok: true }))
  .route('/api/auth', auth)
  .route('/api/extension', extension)
  .route('/api/ingest', ingest)
  .route('/api', groupRoutes)
  .get('/api/me', async (c) => {
    const user = await sessionUser(c)
    return user ? c.json(user) : c.json({ error: 'unauthenticated' }, 401)
  })

// In development Vite serves the web UI. In production the backend does, and any
// path that is not a file or an API route gets the single-page app.
if (env.webDist) {
  const index = serveStatic({ root: env.webDist, path: 'index.html' })
  app.use(serveStatic({ root: env.webDist }))
  app.get('*', (c, next) => (c.req.path.startsWith('/api/') ? next() : index(c, next)))
}
