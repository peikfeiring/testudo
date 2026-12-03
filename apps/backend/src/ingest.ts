import { gameworldFromUrl } from '@testudo/parsers'
import type { Capture, IngestResult } from '@testudo/protocol'
import { and, eq, notInArray } from 'drizzle-orm'
import { Hono } from 'hono'
import { db } from './db/client.ts'
import {
  accounts,
  accountUsers,
  gameworlds,
  groups,
  mapVillages,
  memberships,
  villages,
} from './db/schema.ts'
import { extensionUser } from './extension.ts'
import { syncMembershipsIfStale } from './memberships.ts'

const MAX_VILLAGES = 500
const MAX_NAME = 100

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
  }
  return capture as Capture
}

export const ingest = new Hono().post('/', async (c) => {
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
      const { name, x, y } = village
      await tx
        .insert(villages)
        .values({ groupId: group.id, accountId, travianVillageId: village.id, name, x, y })
        .onConflictDoUpdate({
          target: [villages.accountId, villages.travianVillageId],
          set: { name, x, y },
        })
    }
  })
  return c.json<IngestResult>({ synced: true, group: group.name, account: ownPlayer.name })
})
