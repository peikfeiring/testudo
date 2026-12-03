import { Hono } from 'hono'
import { auth, sessionUser } from './auth.ts'
import { extension } from './extension.ts'

export const app = new Hono()
  .get('/api/health', (c) => c.json({ ok: true }))
  .route('/api/auth', auth)
  .route('/api/extension', extension)
  .get('/api/me', async (c) => {
    const user = await sessionUser(c)
    return user ? c.json(user) : c.json({ error: 'unauthenticated' }, 401)
  })
