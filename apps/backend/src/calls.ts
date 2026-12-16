import type { DefCall } from '@testudo/protocol'
import { and, eq, gt, inArray, isNull, lte, sql, type SQL } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { sessionUser } from './auth.ts'
import { callMessage, callPlace } from './call-message.ts'
import { db } from './db/client.ts'
import {
  accountUsers,
  defCalls,
  groups,
  incomingAttacks,
  mapVillages,
  memberships,
  pledges,
  reinforcements,
  users,
  villages,
} from './db/schema.ts'
import { editCallMessage, sendCallMessage } from './discord.ts'
import { roleOf, syncMembershipsIfStale } from './memberships.ts'

type SessionUser = NonNullable<Awaited<ReturnType<typeof sessionUser>>>

export const MAX_COORDINATE = 400
const MAX_LANDS_IN_SECONDS = 30 * 24 * 60 * 60
const MAX_UPKEEP = 10_000_000
const MAX_NOTE = 500

const inProgress = inArray(defCalls.status, ['draft', 'open'])

export async function loadCalls(where: SQL | undefined): Promise<DefCall[]> {
  const calls = await db
    .select({
      id: defCalls.id,
      groupId: defCalls.groupId,
      status: defCalls.status,
      x: defCalls.targetX,
      y: defCalls.targetY,
      villageName: mapVillages.name,
      playerName: mapVillages.playerName,
      landingAt: defCalls.landingAt,
      upkeepNeeded: defCalls.upkeepNeeded,
      note: defCalls.note,
      createdBy: users.discordUsername,
    })
    .from(defCalls)
    .innerJoin(groups, eq(groups.id, defCalls.groupId))
    .leftJoin(
      mapVillages,
      and(
        eq(mapVillages.gameworldId, groups.gameworldId),
        eq(mapVillages.x, defCalls.targetX),
        eq(mapVillages.y, defCalls.targetY),
      ),
    )
    .leftJoin(users, eq(users.id, defCalls.createdByUserId))
    .where(where)
    .orderBy(defCalls.landingAt, defCalls.id)
  if (calls.length === 0) return []

  const callIds = calls.map((call) => call.id)
  const sent = await db
    .select({
      id: reinforcements.id,
      defCallId: reinforcements.defCallId,
      userId: reinforcements.userId,
      sender: users.discordUsername,
      upkeep: reinforcements.upkeep,
      verified: reinforcements.verified,
    })
    .from(reinforcements)
    .innerJoin(users, eq(users.id, reinforcements.userId))
    .where(inArray(reinforcements.defCallId, callIds))
    .orderBy(reinforcements.id)
  const answers = await db
    .select({
      defCallId: pledges.defCallId,
      userId: pledges.userId,
      user: users.discordUsername,
      response: pledges.response,
    })
    .from(pledges)
    .innerJoin(users, eq(users.id, pledges.userId))
    .where(inArray(pledges.defCallId, callIds))
    .orderBy(pledges.createdAt)
  const coming = await db
    .select({
      defCallId: incomingAttacks.defCallId,
      x: incomingAttacks.originX,
      y: incomingAttacks.originY,
      villageName: mapVillages.name,
      playerName: mapVillages.playerName,
      landingAt: incomingAttacks.landingAt,
    })
    .from(incomingAttacks)
    .innerJoin(groups, eq(groups.id, incomingAttacks.groupId))
    .leftJoin(
      mapVillages,
      and(
        eq(mapVillages.gameworldId, groups.gameworldId),
        eq(mapVillages.x, incomingAttacks.originX),
        eq(mapVillages.y, incomingAttacks.originY),
      ),
    )
    .where(inArray(incomingAttacks.defCallId, callIds))
    .orderBy(incomingAttacks.landingAt, incomingAttacks.wave, incomingAttacks.id)

  return calls.map(({ villageName, playerName, landingAt, ...call }) => {
    const mine = sent.filter((row) => row.defCallId === call.id)
    const sum = (verified: boolean) =>
      mine.filter((row) => row.verified === verified).reduce((total, row) => total + row.upkeep, 0)
    return {
      ...call,
      village: villageName === null ? null : { name: villageName, player: playerName! },
      landingAt: landingAt.toISOString(),
      upkeepSent: { verified: sum(true), unverified: sum(false) },
      reinforcements: mine.map(({ defCallId: _, ...row }) => row),
      pledges: answers
        .filter((row) => row.defCallId === call.id)
        .map(({ defCallId: _, ...row }) => row),
      attacks: coming
        .filter((row) => row.defCallId === call.id)
        .map((row) => ({
          x: row.x,
          y: row.y,
          village: row.villageName === null ? null : { name: row.villageName, player: row.playerName! },
          landingAt: row.landingAt.toISOString(),
        })),
    }
  })
}

// Discord allows a hundred mentions in a message; far fewer keeps a ping meaningful.
const MAX_PINGS = 25

// The Discord ids of the defenders to ping about a new call: those with a synced
// village within the given distance of the target, nearest first. Whoever plays the
// attacked account or made the call knows already. The distance is a straight line
// and ignores that the map wraps around at its edges.
async function defendersNear(call: typeof defCalls.$inferSelect, distance: number) {
  const theirs = await db
    .select({
      userId: users.id,
      discordUserId: users.discordUserId,
      x: villages.x,
      y: villages.y,
    })
    .from(villages)
    .innerJoin(accountUsers, eq(accountUsers.accountId, villages.accountId))
    .innerJoin(
      memberships,
      and(
        eq(memberships.groupId, villages.groupId),
        eq(memberships.userId, accountUsers.userId),
        eq(memberships.defender, true),
      ),
    )
    .innerJoin(users, eq(users.id, accountUsers.userId))
    .where(eq(villages.groupId, call.groupId))
  const away = (village: { x: number; y: number }) =>
    Math.hypot(village.x - call.targetX, village.y - call.targetY)
  const knows = new Set(theirs.filter((village) => away(village) === 0).map((v) => v.userId))
  const nearest = new Map<string, number>()
  for (const village of theirs) {
    if (knows.has(village.userId) || village.userId === call.createdByUserId) continue
    if (away(village) > distance) continue
    nearest.set(
      village.discordUserId,
      Math.min(away(village), nearest.get(village.discordUserId) ?? Infinity),
    )
  }
  return [...nearest]
    .sort((a, b) => a[1] - b[1])
    .slice(0, MAX_PINGS)
    .map(([discordUserId]) => discordUserId)
}

// Brings the call's Discord message up to date, or posts it for a new call. Discord
// being down, or the bot lacking a permission, must not undo what the member just
// did, so a failure is logged and the call carries on in the web UI alone.
export async function publishCall(callId: number, isNew = false) {
  try {
    const [call] = await loadCalls(eq(defCalls.id, callId))
    const [posted] = await db
      .select({
        row: defCalls,
        defChannelId: groups.defChannelId,
        pingDistance: groups.pingDistance,
      })
      .from(defCalls)
      .innerJoin(groups, eq(groups.id, defCalls.groupId))
      .where(eq(defCalls.id, callId))
    if (!call || !posted) return
    const { discordChannelId, discordMessageId } = posted.row
    if (discordChannelId && discordMessageId) {
      await editCallMessage(discordChannelId, discordMessageId, callMessage(call))
    } else if (isNew) {
      const messageId = await sendCallMessage(
        posted.defChannelId,
        callMessage(call),
        callPlace(call),
        await defendersNear(posted.row, posted.pingDistance),
      )
      if (messageId) {
        await db
          .update(defCalls)
          .set({ discordChannelId: posted.defChannelId, discordMessageId: messageId })
          .where(eq(defCalls.id, callId))
      }
    }
  } catch (error) {
    console.error(`call ${callId}: its Discord message was not updated`, error)
  }
}

export const roleIn = async (groupId: number, userId: number) =>
  (
    await db
      .select({ role: roleOf })
      .from(memberships)
      .where(and(eq(memberships.groupId, groupId), eq(memberships.userId, userId)))
  )[0]?.role

// A call the user may see: one in a group they belong to.
async function callAccess(userId: number, callId: number | null) {
  if (callId === null) return undefined
  const [row] = await db
    .select({ call: defCalls, role: roleOf })
    .from(defCalls)
    .innerJoin(
      memberships,
      and(eq(memberships.groupId, defCalls.groupId), eq(memberships.userId, userId)),
    )
    .where(eq(defCalls.id, callId))
  return row
}
type Access = NonNullable<Awaited<ReturnType<typeof callAccess>>>

async function mayCancel(userId: number, { call, role }: Access) {
  if (role !== 'member' || call.createdByUserId === userId) return true
  const [attacked] = await db
    .select({ id: villages.id })
    .from(villages)
    .innerJoin(accountUsers, eq(accountUsers.accountId, villages.accountId))
    .where(
      and(
        eq(villages.groupId, call.groupId),
        eq(villages.x, call.targetX),
        eq(villages.y, call.targetY),
        eq(accountUsers.userId, userId),
      ),
    )
    .limit(1)
  return !!attacked
}

const REFUSALS = {
  not_found: { status: 404, error: 'There is no such call in your groups.' },
  not_allowed: {
    status: 403,
    error:
      'Only the attacked player, whoever made the call, def leaders and admins can cancel it.',
  },
  closed: { status: 409, error: 'This call is closed.' },
  not_allowed_to_open: {
    status: 403,
    error: 'Only the attacked player, def leaders and admins can call for defense here.',
  },
  not_a_draft: { status: 409, error: 'Defense is already called for here.' },
  not_yours: { status: 404, error: 'You have no such hand-entered troops on this call.' },
} as const
export type Refusal = keyof typeof REFUSALS
export const refusalText = (refusal: Refusal) => REFUSALS[refusal].error

export async function cancelCall(userId: number, callId: number | null): Promise<Refusal | null> {
  const access = await callAccess(userId, callId)
  if (!access) return 'not_found'
  if (!(await mayCancel(userId, access))) return 'not_allowed'
  const cancelled = await db
    .update(defCalls)
    .set({ status: 'cancelled' })
    .where(and(eq(defCalls.id, access.call.id), inProgress))
    .returning({ id: defCalls.id })
  if (!cancelled.length) return 'closed'
  await publishCall(access.call.id)
  return null
}

// Troops a pasted rally point showed leaving for the village before anybody called
// for them, and that are still on their way, count toward the call.
const takeTroopsOnTheirWay = (call: {
  id: number
  groupId: number
  targetX: number
  targetY: number
  landingAt: Date
}) =>
  db
    .update(reinforcements)
    .set({ defCallId: call.id })
    .where(
      and(
        eq(reinforcements.groupId, call.groupId),
        eq(reinforcements.destinationX, call.targetX),
        eq(reinforcements.destinationY, call.targetY),
        eq(reinforcements.verified, true),
        isNull(reinforcements.defCallId),
        gt(reinforcements.arrivalAt, new Date()),
        lte(reinforcements.arrivalAt, call.landingAt),
      ),
    )

// Opens a draft made from the attacks a pasted rally point showed: from here on it
// is a call like one made by hand, by whoever opened it.
async function openDraft(
  userId: number,
  callId: number | null,
  upkeepNeeded: number,
  note: string | null,
): Promise<Refusal | null> {
  const access = await callAccess(userId, callId)
  if (!access) return 'not_found'
  if (!(await mayCancel(userId, access))) return 'not_allowed_to_open'
  const [opened] = await db
    .update(defCalls)
    .set({ status: 'open', upkeepNeeded, note, createdByUserId: userId })
    .where(and(eq(defCalls.id, access.call.id), eq(defCalls.status, 'draft')))
    .returning()
  if (!opened) return access.call.status === 'open' ? 'not_a_draft' : 'closed'
  await takeTroopsOnTheirWay(opened)
  await publishCall(opened.id, true)
  return null
}

export async function setPledge(
  userId: number,
  callId: number | null,
  response: 'sending' | 'cant_help',
): Promise<Refusal | null> {
  const access = await callAccess(userId, callId)
  if (!access) return 'not_found'
  const { call } = access
  if (call.status !== 'open') return 'closed'
  await db
    .insert(pledges)
    .values({ groupId: call.groupId, defCallId: call.id, userId, response })
    .onConflictDoUpdate({ target: [pledges.defCallId, pledges.userId], set: { response } })
  await publishCall(call.id)
  return null
}

// Troops a member says they sent, without pasting their rally point. They count
// toward the call and stay marked as unverified.
export async function logSentTroops(
  userId: number,
  callId: number | null,
  upkeep: number,
): Promise<Refusal | null> {
  const access = await callAccess(userId, callId)
  if (!access) return 'not_found'
  const { call } = access
  if (call.status !== 'open') return 'closed'
  await db.insert(reinforcements).values({
    groupId: call.groupId,
    defCallId: call.id,
    userId,
    destinationX: call.targetX,
    destinationY: call.targetY,
    units: {},
    upkeep,
    verified: false,
  })
  await publishCall(call.id)
  return null
}

export async function removeSentTroops(
  userId: number,
  callId: number | null,
  reinforcementId: number | null,
): Promise<Refusal | null> {
  const access = await callAccess(userId, callId)
  if (!access) return 'not_found'
  if (access.call.status !== 'open') return 'closed'
  if (reinforcementId === null) return 'not_yours'
  const removed = await db
    .delete(reinforcements)
    .where(
      and(
        eq(reinforcements.id, reinforcementId),
        eq(reinforcements.defCallId, access.call.id),
        eq(reinforcements.userId, userId),
        eq(reinforcements.verified, false),
      ),
    )
    .returning({ id: reinforcements.id })
  if (!removed.length) return 'not_yours'
  await publishCall(access.call.id)
  return null
}

export async function closeLandedCalls() {
  const landed = await db
    .update(defCalls)
    .set({ status: 'landed' })
    .where(and(inProgress, lte(defCalls.landingAt, new Date())))
    .returning({ id: defCalls.id })
  for (const call of landed) await publishCall(call.id)
  return landed
}

export const whole = (value: unknown) => {
  const number = typeof value === 'string' && value !== '' ? Number(value) : value
  return Number.isInteger(number) ? (number as number) : null
}
export const between = (value: number | null, low: number, high: number): value is number =>
  value !== null && value >= low && value <= high
export const isUpkeep = (value: number | null): value is number =>
  between(value, 1, MAX_UPKEEP)

export const NOT_IN_GROUP = 'You are not in that group.'
const BAD_UPKEEP = 'Give the amount as crop upkeep, a whole number above zero.'

const refuse = (c: Context, refusal: Refusal) =>
  c.json({ error: REFUSALS[refusal].error }, REFUSALS[refusal].status)

export const calls = new Hono<{ Variables: { user: SessionUser } }>()
  .use(async (c, next) => {
    const user = await sessionUser(c)
    if (!user) return c.json({ error: 'unauthenticated' }, 401)
    await syncMembershipsIfStale(user)
    c.set('user', user)
    await next()
  })
  .get('/', async (c) => {
    const groupId = whole(c.req.query('group'))
    if (groupId === null || !(await roleIn(groupId, c.get('user').id))) {
      return c.json({ error: NOT_IN_GROUP }, 403)
    }
    return c.json({ calls: await loadCalls(and(eq(defCalls.groupId, groupId), inProgress)) })
  })
  .post('/', async (c) => {
    const user = c.get('user')
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const groupId = whole(body?.groupId)
    if (groupId === null || !(await roleIn(groupId, user.id))) {
      return c.json({ error: NOT_IN_GROUP }, 403)
    }
    const x = whole(body?.x)
    const y = whole(body?.y)
    const landsInSeconds = whole(body?.landsInSeconds)
    const upkeepNeeded = whole(body?.upkeepNeeded)
    const note = typeof body?.note === 'string' ? body.note.trim() : ''
    if (!between(x, -MAX_COORDINATE, MAX_COORDINATE) || !between(y, -MAX_COORDINATE, MAX_COORDINATE)) {
      return c.json({ error: 'Those are not coordinates on the map.' }, 400)
    }
    if (!between(landsInSeconds, 1, MAX_LANDS_IN_SECONDS)) {
      return c.json({ error: 'Give the time until the attack lands, like 1:23:45.' }, 400)
    }
    if (!isUpkeep(upkeepNeeded)) return c.json({ error: BAD_UPKEEP }, 400)
    if (note.length > MAX_NOTE) {
      return c.json({ error: `Keep the note under ${MAX_NOTE} characters.` }, 400)
    }

    const target = and(
      eq(defCalls.groupId, groupId),
      eq(defCalls.targetX, x),
      eq(defCalls.targetY, y),
      inProgress,
    )
    const [created] = await db
      .insert(defCalls)
      .values({
        groupId,
        targetX: x,
        targetY: y,
        landingAt: new Date(Date.now() + landsInSeconds * 1000),
        upkeepNeeded,
        note: note || null,
        status: 'open',
        createdByUserId: user.id,
      })
      .onConflictDoNothing({
        target: [defCalls.groupId, defCalls.targetX, defCalls.targetY],
        where: sql`status in ('draft', 'open')`,
      })
      .returning()
    if (!created) {
      const [existing] = await db.select({ id: defCalls.id }).from(defCalls).where(target)
      return c.json(
        { error: 'That village already has a call in progress.', callId: existing?.id },
        409,
      )
    }
    await takeTroopsOnTheirWay(created)
    await publishCall(created.id, true)
    const [call] = await loadCalls(eq(defCalls.id, created.id))
    return c.json(call, 201)
  })
  // The asking user's own villages in the group: the usual targets of a call.
  .get('/villages', async (c) => {
    const user = c.get('user')
    const groupId = whole(c.req.query('group'))
    if (groupId === null || !(await roleIn(groupId, user.id))) {
      return c.json({ error: NOT_IN_GROUP }, 403)
    }
    const mine = await db
      .select({ name: villages.name, x: villages.x, y: villages.y })
      .from(villages)
      .innerJoin(accountUsers, eq(accountUsers.accountId, villages.accountId))
      .where(and(eq(villages.groupId, groupId), eq(accountUsers.userId, user.id)))
      .orderBy(villages.name, villages.id)
    return c.json({ villages: mine })
  })
  .get('/target', async (c) => {
    const groupId = whole(c.req.query('group'))
    const x = whole(c.req.query('x'))
    const y = whole(c.req.query('y'))
    if (groupId === null || !(await roleIn(groupId, c.get('user').id))) {
      return c.json({ error: NOT_IN_GROUP }, 403)
    }
    if (x === null || y === null) return c.json({ village: null })
    const [village] = await db
      .select({ name: mapVillages.name, player: mapVillages.playerName })
      .from(mapVillages)
      .innerJoin(groups, eq(groups.gameworldId, mapVillages.gameworldId))
      .where(and(eq(groups.id, groupId), eq(mapVillages.x, x), eq(mapVillages.y, y)))
    return c.json({ village: village ?? null })
  })
  .get('/:id', async (c) => {
    const user = c.get('user')
    const access = await callAccess(user.id, whole(c.req.param('id')))
    if (!access) return refuse(c, 'not_found')
    const [call] = await loadCalls(eq(defCalls.id, access.call.id))
    const closed = access.call.status === 'landed' || access.call.status === 'cancelled'
    return c.json({ call, canCancel: !closed && (await mayCancel(user.id, access)) })
  })
  .post('/:id/open', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const upkeepNeeded = whole(body?.upkeepNeeded)
    const note = typeof body?.note === 'string' ? body.note.trim() : ''
    if (!isUpkeep(upkeepNeeded)) return c.json({ error: BAD_UPKEEP }, 400)
    if (note.length > MAX_NOTE) {
      return c.json({ error: `Keep the note under ${MAX_NOTE} characters.` }, 400)
    }
    const refusal = await openDraft(
      c.get('user').id,
      whole(c.req.param('id')),
      upkeepNeeded,
      note || null,
    )
    return refusal ? refuse(c, refusal) : c.body(null, 204)
  })
  .post('/:id/cancel', async (c) => {
    const refusal = await cancelCall(c.get('user').id, whole(c.req.param('id')))
    return refusal ? refuse(c, refusal) : c.body(null, 204)
  })
  .post('/:id/sent', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { upkeep?: unknown } | null
    const upkeep = whole(body?.upkeep)
    if (!isUpkeep(upkeep)) return c.json({ error: BAD_UPKEEP }, 400)
    const refusal = await logSentTroops(c.get('user').id, whole(c.req.param('id')), upkeep)
    return refusal ? refuse(c, refusal) : c.body(null, 204)
  })
  .delete('/:id/sent/:reinforcementId', async (c) => {
    const refusal = await removeSentTroops(
      c.get('user').id,
      whole(c.req.param('id')),
      whole(c.req.param('reinforcementId')),
    )
    return refusal ? refuse(c, refusal) : c.body(null, 204)
  })
