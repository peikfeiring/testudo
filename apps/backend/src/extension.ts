import { randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { hashToken, sessionUser } from './auth.ts'
import { db } from './db/client.ts'
import { extensionTokens, users } from './db/schema.ts'

export async function extensionUser(c: Context) {
  const token = c.req.header('authorization')?.match(/^Bearer (.+)$/)?.[1]
  if (!token) return null
  const [user] = await db
    .select({
      id: users.id,
      discordUserId: users.discordUserId,
      discordUsername: users.discordUsername,
    })
    .from(extensionTokens)
    .innerJoin(users, eq(users.id, extensionTokens.userId))
    .where(eq(extensionTokens.id, hashToken(token)))
  return user ?? null
}

export const extension = new Hono()
  .post('/pair', async (c) => {
    const user = await sessionUser(c)
    if (!user) return c.json({ error: 'unauthenticated' }, 401)
    const token = randomBytes(32).toString('base64url')
    await db.insert(extensionTokens).values({ id: hashToken(token), userId: user.id })
    return c.json({ token })
  })
  .get('/status', async (c) => {
    const user = await extensionUser(c)
    return user
      ? c.json({ discordUsername: user.discordUsername })
      : c.json({ error: 'unauthenticated' }, 401)
  })
