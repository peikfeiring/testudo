import { gameworldFromUrl } from '@testudo/parsers'
import type { Capture, IngestResult, ParserFailure } from '@testudo/protocol'
import { and, eq, notInArray, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { db } from './db/client.ts'
import {
  accounts,
  accountUsers,
  gameworlds,
  groups,
  mapVillages,
  memberships,
  parserFailures,
  villages,
} from './db/schema.ts'
import { extensionUser } from './extension.ts'
import { syncMembershipsIfStale } from './memberships.ts'

const MAX_VILLAGES = 500
const MAX_NAME = 100
const MAX_ATTACKS = 10_000

const isInt = (value: unknown): value is number => Number.isInteger(value)
const isName = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_NAME

function readCapture(body: unknown): Capture | null {
  const capture = body as Partial<Capture> | null
  const own = capture?.ownPlayer
  if (typeof capture?.gameworld !== 'string' || !gameworldFromUrl(`https://${capture.gameworld}`)) {
    return null
  }
  if (!own || !isName(own.name) || !Array.isArray(own.villages)) return null
  if (own.villages.length > MAX_VILLAGES) return null
  for (const village of own.villages) {
    if (!isInt(village?.id) || !isInt(village.x) || !isInt(village.y)) return null
    if (typeof village.name !== 'string' || village.name.length > MAX_NAME) return null
    const attacks = village.incomingAttacks
    if (attacks !== undefined && (!isInt(attacks) || attacks < 0 || attacks > MAX_ATTACKS)) {
      return null
    }
  }
  return capture as Capture
}

// Short, plain values only: a report says where a parser failed, never what was on the page.
const FAILURE_FIELDS = {
  parser: /^\w{1,50}$/,
  page: /^\/[\w./-]{0,100}$/,
  error: /^[\w ]{1,50}$/,
  version: /^[\w.-]{1,20}$/,
}

function readFailure(body: unknown): ParserFailure | null {
  const failure = body as Partial<ParserFailure> | null
  if (typeof failure?.gameworld !== 'string' || !gameworldFromUrl(`https://${failure.gameworld}`)) {
    return null
  }
  for (const [field, allowed] of Object.entries(FAILURE_FIELDS)) {
    const value = failure[field as keyof typeof FAILURE_FIELDS]
    if (typeof value !== 'string' || !allowed.test(value)) return null
  }
  const { gameworld, parser, page, error, version } = failure as ParserFailure
  return { gameworld, parser, page, error, version }
}

export const ingest = new Hono()
  .post('/failures', async (c) => {
    const user = await extensionUser(c)
    if (!user) return c.json({ error: 'unauthenticated' }, 401)
    const failure = readFailure(await c.req.json().catch(() => null))
    if (!failure) return c.json({ error: 'malformed report' }, 400)
    const [row] = await db
      .insert(parserFailures)
      .values(failure)
      .onConflictDoUpdate({
        target: [
          parserFailures.gameworld,
          parserFailures.parser,
          parserFailures.page,
          parserFailures.error,
          parserFailures.version,
        ],
        // The database's clock, like the default that stamped the first sighting.
        set: { count: sql`${parserFailures.count} + 1`, lastSeenAt: sql`now()` },
      })
      .returning({ count: parserFailures.count })
    if (row!.count === 1) console.error('a parser failed in a way not seen before', failure)
    return c.body(null, 204)
  })
  .post('/', async (c) => {
  const user = await extensionUser(c)
  if (!user) return c.json({ error: 'unauthenticated' }, 401)
  const capture = readCapture(await c.req.json().catch(() => null))
  if (!capture) return c.json({ error: 'malformed capture' }, 400)
  const { ownPlayer } = capture

  await syncMembershipsIfStale(user)
  const [group] = await db
    .select({ id: groups.id, name: groups.name, gameworldId: groups.gameworldId })
    .from(memberships)
    .innerJoin(groups, eq(groups.id, memberships.groupId))
    .innerJoin(gameworlds, eq(gameworlds.id, groups.gameworldId))
    .where(and(eq(memberships.userId, user.id), eq(gameworlds.host, capture.gameworld)))
  if (!group) return c.json<IngestResult>({ synced: false, reason: 'no_group' })

  // The page does not carry the player's id, but the map import does. A player who
  // registered after the last import is not on it yet.
  const [onMap] = await db
    .select({ travianPlayerId: mapVillages.travianPlayerId })
    .from(mapVillages)
    .where(
      and(eq(mapVillages.gameworldId, group.gameworldId), eq(mapVillages.playerName, ownPlayer.name)),
    )
    .limit(1)
  if (!onMap) return c.json<IngestResult>({ synced: false, reason: 'account_not_on_map' })

  await db.transaction(async (tx) => {
    const [account] = await tx
      .insert(accounts)
      .values({
        groupId: group.id,
        travianPlayerId: onMap.travianPlayerId,
        name: ownPlayer.name,
        villagesCapturedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [accounts.groupId, accounts.travianPlayerId],
        set: { name: ownPlayer.name, villagesCapturedAt: new Date() },
      })
      .returning({ id: accounts.id })
    const accountId = account!.id

    await tx
      .insert(accountUsers)
      .values({ groupId: group.id, accountId, userId: user.id })
      .onConflictDoNothing()

    await tx.delete(villages).where(
      and(
        eq(villages.accountId, accountId),
        notInArray(villages.travianVillageId, [0, ...ownPlayer.villages.map((v) => v.id)]),
      ),
    )
    for (const village of ownPlayer.villages) {
      const { name, x, y, incomingAttacks } = village
      // An older extension reads no attack count, and must not wipe one that a
      // newer extension of the same account has just stored.
      const read =
        incomingAttacks === undefined
          ? { name, x, y }
          : { name, x, y, incomingAttacks, attacksReadAt: new Date() }
      await tx
        .insert(villages)
        .values({ groupId: group.id, accountId, travianVillageId: village.id, ...read })
        .onConflictDoUpdate({
          target: [villages.accountId, villages.travianVillageId],
          set: read,
        })
    }
  })
  return c.json<IngestResult>({ synced: true, group: group.name, account: ownPlayer.name })
})
