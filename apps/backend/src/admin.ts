import type { ParserFailureReport } from '@testudo/protocol'
import { desc, eq, ilike } from 'drizzle-orm'
import { Hono } from 'hono'
import { sessionUser } from './auth.ts'
import { db } from './db/client.ts'
import { parserFailures, users } from './db/schema.ts'
import { env } from './env.ts'

const SEARCH_RESULTS = 10
const MAX_ALLOWED = 500
const MAX_FAILURES = 100

// The owner is whoever runs this Testudo, named by Discord user id in the settings.
// They decide who may create groups, and see where the parsers fail on pasted pages.
export const admin = new Hono()
  .use(async (c, next) => {
    const user = await sessionUser(c)
    if (!user) return c.json({ error: 'unauthenticated' }, 401)
    if (user.discordUserId !== env.ownerDiscordUserId) return c.json({ error: 'forbidden' }, 403)
    await next()
  })
  // Without a search: the people who may create groups. With one: the first few
  // people whose Discord name contains it, whether they may or not.
  .get('/users', async (c) => {
    const search = c.req.query('search')?.trim()
    return c.json(
      await db
        .select({
          id: users.id,
          discordUsername: users.discordUsername,
          canCreateGroups: users.canCreateGroups,
        })
        .from(users)
        .where(
          search
            ? ilike(users.discordUsername, `%${search.replace(/[\\%_]/g, '\\$&')}%`)
            : eq(users.canCreateGroups, true),
        )
        .orderBy(users.discordUsername)
        .limit(search ? SEARCH_RESULTS : MAX_ALLOWED),
    )
  })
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
  .get('/parser-failures', async (c) => {
    const rows = await db
      .select()
      .from(parserFailures)
      .orderBy(desc(parserFailures.lastSeenAt))
      .limit(MAX_FAILURES)
    return c.json<ParserFailureReport[]>(
      rows.map(({ id: _, firstSeenAt, lastSeenAt, ...failure }) => ({
        ...failure,
        firstSeenAt: firstSeenAt.toISOString(),
        lastSeenAt: lastSeenAt.toISOString(),
      })),
    )
  })
