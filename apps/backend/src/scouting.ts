import type { ScoutReport } from '@testudo/parsers'
import type { ScoutKind, ScoutReportOutcome, ScoutRequest } from '@testudo/protocol'
import { and, eq, isNull, lt, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { Hono } from 'hono'
import { sessionUser } from './auth.ts'
import { between, MAX_COORDINATE, NOT_IN_GROUP, roleIn, whole } from './calls.ts'
import { db } from './db/client.ts'
import { groups, mapVillages, memberships, scoutRequests, users } from './db/schema.ts'
import { sendScoutReport, sendScoutRequest } from './discord.ts'
import { roleOf, syncMembershipsIfStale } from './memberships.ts'
import { scoutReportMessage, scoutRequestMessage } from './scout-message.ts'

type SessionUser = NonNullable<Awaited<ReturnType<typeof sessionUser>>>

// A request is one line on the dashboard, and so is its note.
const MAX_NOTE = 200
const KINDS: ScoutKind[] = ['resources', 'defenses']

const isOpen = eq(scoutRequests.status, 'open')
const scouts = alias(users, 'scouts')

async function loadRequests(where: SQL | undefined): Promise<ScoutRequest[]> {
  const rows = await db
    .select({
      id: scoutRequests.id,
      groupId: scoutRequests.groupId,
      x: scoutRequests.targetX,
      y: scoutRequests.targetY,
      kind: scoutRequests.kind,
      villageName: mapVillages.name,
      playerName: mapVillages.playerName,
      note: scoutRequests.note,
      requestedByUserId: scoutRequests.requestedByUserId,
      requestedBy: users.discordUsername,
      scoutUserId: scoutRequests.scoutUserId,
      scout: scouts.discordUsername,
    })
    .from(scoutRequests)
    .innerJoin(groups, eq(groups.id, scoutRequests.groupId))
    .leftJoin(
      mapVillages,
      and(
        eq(mapVillages.gameworldId, groups.gameworldId),
        eq(mapVillages.x, scoutRequests.targetX),
        eq(mapVillages.y, scoutRequests.targetY),
      ),
    )
    .innerJoin(users, eq(users.id, scoutRequests.requestedByUserId))
    .leftJoin(scouts, eq(scouts.id, scoutRequests.scoutUserId))
    .where(where)
    .orderBy(scoutRequests.createdAt, scoutRequests.id)
  return rows.map(
    ({ villageName, playerName, requestedByUserId, requestedBy, scoutUserId, scout, ...row }) => ({
      ...row,
      village: villageName === null ? null : { name: villageName, player: playerName! },
      requestedBy: { userId: requestedByUserId, name: requestedBy },
      scout: scoutUserId === null ? null : { userId: scoutUserId, name: scout! },
    }),
  )
}

// Answers the group's open request for the scouted village: the report is posted in
// Discord with a mention of whoever asked, and the request is closed. The report is
// kept nowhere else, so the request stays open when it could not be posted. Only a
// report from after the request answers it: an older one says what the village held
// before anybody asked. Scouts look at resources or at defenses, so a report answers
// the request for what it shows and not the one for the other.
export async function answerScoutRequest(
  groupId: number,
  scoutedBy: string,
  report: ScoutReport,
): Promise<ScoutReportOutcome> {
  const onVillage = and(
    eq(scoutRequests.groupId, groupId),
    eq(scoutRequests.targetX, report.target.x),
    eq(scoutRequests.targetY, report.target.y),
    isOpen,
  )
  const ofKind = and(onVillage, eq(scoutRequests.kind, report.kind))
  const [request] = await loadRequests(
    and(ofKind, lt(scoutRequests.createdAt, new Date(report.at))),
  )
  if (!request) {
    if ((await loadRequests(ofKind)).length) return 'too_old'
    return (await loadRequests(onVillage)).length ? 'other_kind' : 'not_asked'
  }
  const [to] = await db
    .select({
      channelId: groups.scoutChannelId,
      askedBy: users.discordUserId,
    })
    .from(groups)
    .innerJoin(users, eq(users.id, request.requestedBy.userId))
    .where(eq(groups.id, groupId))
  try {
    const message = scoutReportMessage(request, report, scoutedBy)
    if (!(await sendScoutReport(to!.channelId, message, to!.askedBy))) return 'not_posted'
  } catch (error) {
    console.error(`scouting request ${request.id}: the report was not posted in Discord`, error)
    return 'not_posted'
  }
  await db
    .update(scoutRequests)
    .set({ status: 'scouted' })
    .where(and(eq(scoutRequests.id, request.id), isOpen))
  return 'posted'
}

const NOT_FOUND = 'There is no such scouting request in your groups.'
const CLOSED = 'This scouting request is closed.'

export const scouting = new Hono<{
  Variables: { user: SessionUser; request: typeof scoutRequests.$inferSelect; role: string }
}>()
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
    return c.json({
      requests: await loadRequests(and(eq(scoutRequests.groupId, groupId), isOpen)),
    })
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
    const kind = KINDS.find((known) => known === body?.kind)
    const note = typeof body?.note === 'string' ? body.note.trim() : ''
    if (!between(x, -MAX_COORDINATE, MAX_COORDINATE) || !between(y, -MAX_COORDINATE, MAX_COORDINATE)) {
      return c.json({ error: 'Those are not coordinates on the map.' }, 400)
    }
    if (!kind) {
      return c.json(
        { error: 'Say what to scout: troops and resources, or troops and defenses.' },
        400,
      )
    }
    if (note.length > MAX_NOTE) {
      return c.json({ error: `Keep the note under ${MAX_NOTE} characters.` }, 400)
    }
    const [created] = await db
      .insert(scoutRequests)
      .values({
        groupId,
        targetX: x,
        targetY: y,
        kind,
        note: note || null,
        requestedByUserId: user.id,
      })
      .onConflictDoNothing({
        target: [
          scoutRequests.groupId,
          scoutRequests.targetX,
          scoutRequests.targetY,
          scoutRequests.kind,
        ],
        where: sql`status = 'open'`,
      })
      .returning({ id: scoutRequests.id })
    if (!created) {
      const [existing] = await db
        .select({ id: scoutRequests.id })
        .from(scoutRequests)
        .where(
          and(
            eq(scoutRequests.groupId, groupId),
            eq(scoutRequests.targetX, x),
            eq(scoutRequests.targetY, y),
            eq(scoutRequests.kind, kind),
            isOpen,
          ),
        )
      return c.json(
        { error: 'That village already has a scouting request for that.', requestId: existing?.id },
        409,
      )
    }
    const [request] = await loadRequests(eq(scoutRequests.id, created.id))
    // The request is on the dashboard either way, so Discord being down, or the bot
    // lacking a permission, does not undo it.
    try {
      const [group] = await db
        .select({ channelId: groups.scoutChannelId })
        .from(groups)
        .where(eq(groups.id, groupId))
      await sendScoutRequest(group!.channelId, scoutRequestMessage(request!))
    } catch (error) {
      console.error(`scouting request ${created.id}: it was not posted in Discord`, error)
    }
    return c.json(request, 201)
  })
  // The rest is about one request, which has to be in a group the user belongs to.
  .use('/:id/*', async (c, next) => {
    const requestId = whole(c.req.param('id'))
    const [found] =
      requestId === null
        ? []
        : await db
            .select({ request: scoutRequests, role: roleOf })
            .from(scoutRequests)
            .innerJoin(
              memberships,
              and(
                eq(memberships.groupId, scoutRequests.groupId),
                eq(memberships.userId, c.get('user').id),
              ),
            )
            .where(eq(scoutRequests.id, requestId))
    if (!found) return c.json({ error: NOT_FOUND }, 404)
    if (found.request.status !== 'open') return c.json({ error: CLOSED }, 409)
    c.set('request', found.request)
    c.set('role', found.role)
    await next()
  })
  .post('/:id/scout', async (c) => {
    const userId = c.get('user').id
    const { id } = c.get('request')
    const free = or(isNull(scoutRequests.scoutUserId), eq(scoutRequests.scoutUserId, userId))
    const taken = await db
      .update(scoutRequests)
      .set({ scoutUserId: userId })
      .where(and(eq(scoutRequests.id, id), isOpen, free))
      .returning({ id: scoutRequests.id })
    if (taken.length) return c.body(null, 204)
    const [request] = await loadRequests(eq(scoutRequests.id, id))
    return c.json(
      { error: request?.scout ? `${request.scout.name} is already scouting it.` : CLOSED },
      409,
    )
  })
  .delete('/:id/scout', async (c) => {
    const left = await db
      .update(scoutRequests)
      .set({ scoutUserId: null })
      .where(
        and(
          eq(scoutRequests.id, c.get('request').id),
          isOpen,
          eq(scoutRequests.scoutUserId, c.get('user').id),
        ),
      )
      .returning({ id: scoutRequests.id })
    if (left.length) return c.body(null, 204)
    return c.json({ error: 'You are not the one scouting it.' }, 409)
  })
  .post('/:id/cancel', async (c) => {
    const request = c.get('request')
    if (c.get('role') === 'member' && request.requestedByUserId !== c.get('user').id) {
      return c.json(
        { error: 'Only whoever asked, def leaders and admins can cancel a scouting request.' },
        403,
      )
    }
    const cancelled = await db
      .update(scoutRequests)
      .set({ status: 'cancelled' })
      .where(and(eq(scoutRequests.id, request.id), isOpen))
      .returning({ id: scoutRequests.id })
    return cancelled.length ? c.body(null, 204) : c.json({ error: CLOSED }, 409)
  })
