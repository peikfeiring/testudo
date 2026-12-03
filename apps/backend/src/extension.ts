import { randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { hashToken, sessionUser } from './auth.ts'
import { db } from './db/client.ts'
import { extensionTokens, memberships, users } from './db/schema.ts'
import { syncMembershipsIfStale } from './memberships.ts'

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
    // What the extension sends is only ever stored for a group, so somebody outside
    // every group has no use for a token and does not get one.
    await syncMembershipsIfStale(user)
    const [membership] = await db
      .select({ groupId: memberships.groupId })
      .from(memberships)
      .where(eq(memberships.userId, user.id))
      .limit(1)
    if (!membership) return c.json({ error: 'not in a group' }, 403)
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
