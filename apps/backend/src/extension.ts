import { randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { hashToken, sessionUser } from './auth.ts'
import { db } from './db/client.ts'
import { extensionTokens, users } from './db/schema.ts'

export const extension = new Hono()
  .post('/pair', async (c) => {
    const user = await sessionUser(c)
    if (!user) return c.json({ error: 'unauthenticated' }, 401)
    const token = randomBytes(32).toString('base64url')
    await db.insert(extensionTokens).values({ id: hashToken(token), userId: user.id })
    return c.json({ token })
  })
  .get('/status', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/)?.[1]
    if (!token) return c.json({ error: 'unauthenticated' }, 401)
    const [user] = await db
      .select({ discordUsername: users.discordUsername })
      .from(extensionTokens)
      .innerJoin(users, eq(users.id, extensionTokens.userId))
      .where(eq(extensionTokens.id, hashToken(token)))
    return user ? c.json(user) : c.json({ error: 'unauthenticated' }, 401)
  })
