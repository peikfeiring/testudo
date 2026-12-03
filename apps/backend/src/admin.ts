import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { sessionUser } from './auth.ts'
import { db } from './db/client.ts'
import { users } from './db/schema.ts'
import { env } from './env.ts'

// The owner is whoever runs this Testudo, named by Discord user id in the settings.
// They decide who may create groups.
export const admin = new Hono()
  .use(async (c, next) => {
    const user = await sessionUser(c)
    if (!user) return c.json({ error: 'unauthenticated' }, 401)
    if (user.discordUserId !== env.ownerDiscordUserId) return c.json({ error: 'forbidden' }, 403)
    await next()
  })
  .get('/users', async (c) =>
    c.json(
      await db
        .select({
          id: users.id,
          discordUsername: users.discordUsername,
          canCreateGroups: users.canCreateGroups,
        })
        .from(users)
        .orderBy(users.discordUsername),
    ),
  )
  .put('/users/:id/can-create-groups', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { allowed?: unknown } | null
    if (typeof body?.allowed !== 'boolean') return c.json({ error: 'malformed request' }, 400)
    const updated = await db
      .update(users)
      .set({ canCreateGroups: body.allowed })
      .where(eq(users.id, Number(c.req.param('id'))))
      .returning({ id: users.id })
    return updated.length ? c.body(null, 204) : c.json({ error: 'no such user' }, 404)
  })
