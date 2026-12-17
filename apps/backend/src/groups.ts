import { gameworldFromUrl } from '@testudo/parsers'
import type {
  GroupForce,
  GroupSettings,
  GroupStatus,
  GroupTroops,
  InactiveVillages,
} from '@testudo/protocol'
import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  max,
  min,
  ne,
  or,
  sql,
  sum,
} from 'drizzle-orm'
import { Hono } from 'hono'
import { sessionUser } from './auth.ts'
import { MAX_COORDINATE } from './calls.ts'
import { db } from './db/client.ts'
import {
  accounts,
  accountUsers,
  allianceDepartures,
  defCalls,
  gameworlds,
  groups,
  incomingAttacks,
  mapPlayers,
  mapVillages,
  memberships,
  users,
  villageTroopDays,
  villages,
} from './db/schema.ts'
import { botGuilds, botInviteUrl, guildMember, guildOptions } from './discord.ts'
import { importStaleMaps } from './map/import.ts'
import { roleOf, syncMemberships } from './memberships.ts'
import { forceByDay, upkeepOf } from './units.ts'

type SessionUser = NonNullable<Awaited<ReturnType<typeof sessionUser>>>

const canManage = async (guildId: string, user: SessionUser) =>
  (await guildMember(guildId, user.discordUserId))?.canManage ?? false

const NOT_IN_GROUP = 'You are not in that group.'
// An attack count is only as true as the last page the player sent. A day on, the
// attack has long landed.
const ATTACKS_FRESH_MS = 24 * 60 * 60 * 1000
// The attacks a village's rally point showed have all landed since its mark was
// last read. A mark read after the last of them landed tells of others.
const seenAttacksLanded = sql<boolean>`coalesce((
  select max(${incomingAttacks.landingAt}) between ${villages.attacksReadAt} and now()
  from ${incomingAttacks}
  where ${incomingAttacks.groupId} = ${villages.groupId}
    and ${incomingAttacks.targetX} = ${villages.x}
    and ${incomingAttacks.targetY} = ${villages.y}
), false)`
const NOT_ADMIN = 'Only an admin of the group can change its settings.'
// The game's own tribe holds the first player's place on the map. Its villages
// never grow and are nobody's to find. Checked on ts8.x1.europe.travian.com.
const NATARS_PLAYER_ID = 1
const MAX_FINDER_DISTANCE = 100
const MAX_INACTIVE_DAYS = 60
const MAX_FOUND = 200
const NOT_LEADER = 'Only def leaders and admins of the group can do that.'
const NOT_A_MEMBER = 'That person is not in this group.'
// No two villages on a Travian map are further apart than this.
const MAX_PING_DISTANCE = 600

// The group, if the user is a member of it, with their role in it.
async function groupOf(userId: number, groupId: number) {
  if (!Number.isInteger(groupId)) return undefined
  const [group] = await db
    .select({
      id: groups.id,
      gameworldId: groups.gameworldId,
      guildId: groups.discordGuildId,
      defChannelId: groups.defChannelId,
      pingDistance: groups.pingDistance,
      scoutChannelId: groups.scoutChannelId,
      allianceId: groups.travianAllianceId,
      role: roleOf,
    })
    .from(groups)
    .innerJoin(memberships, eq(memberships.groupId, groups.id))
    .where(and(eq(groups.id, groupId), eq(memberships.userId, userId)))
  return group
}

// The map export gives players outside every alliance the alliance id 0.
const alliancesOn = async (gameworldId: number) =>
  (
    await db
      .select({
        id: mapVillages.travianAllianceId,
        tag: max(mapVillages.allianceTag),
        players: countDistinct(mapVillages.travianPlayerId),
      })
      .from(mapVillages)
      .where(and(eq(mapVillages.gameworldId, gameworldId), gt(mapVillages.travianAllianceId, 0)))
      .groupBy(mapVillages.travianAllianceId)
  )
    .map((alliance) => ({ ...alliance, id: alliance.id!, tag: alliance.tag ?? '' }))
    .sort((a, b) => a.tag.localeCompare(b.tag))

const NO_RIGHT = 'You do not have the right to create groups. Ask the owner of this Testudo.'
const NOT_MANAGER = 'You need the Manage Server permission on that Discord server.'

export const groupRoutes = new Hono<{ Variables: { user: SessionUser } }>()
  .use(async (c, next) => {
    const user = await sessionUser(c)
    if (!user) return c.json({ error: 'unauthenticated' }, 401)
    c.set('user', user)
    await next()
  })
  .get('/groups', async (c) => {
    const user = c.get('user')
    const conflicts = await syncMemberships(user)
    const mine = await db
      .select({
        id: groups.id,
        name: groups.name,
        gameworld: gameworlds.host,
        role: roleOf,
      })
      .from(memberships)
      .innerJoin(groups, eq(groups.id, memberships.groupId))
      .innerJoin(gameworlds, eq(gameworlds.id, groups.gameworldId))
      .where(eq(memberships.userId, user.id))
      .orderBy(groups.name)
    return c.json({ groups: mine, conflicts })
  })
  .get('/groups/:groupId/status', async (c) => {
    const group = await groupOf(c.get('user').id, Number(c.req.param('groupId')))
    if (!group) return c.json({ error: NOT_IN_GROUP }, 403)
    const mine = (
      await db
        .select({ account: accounts.name, villagesCapturedAt: accounts.villagesCapturedAt })
        .from(accountUsers)
        .innerJoin(accounts, eq(accounts.id, accountUsers.accountId))
        .where(and(eq(accountUsers.userId, c.get('user').id), eq(accounts.groupId, group.id)))
        .orderBy(accounts.name)
    ).map(({ account, villagesCapturedAt }) => ({
      account,
      captures: { villages: villagesCapturedAt?.toISOString() ?? null },
    }))
    const underAttack = (
      await db
        .select({
          village: villages.name,
          x: villages.x,
          y: villages.y,
          account: accounts.name,
          readAt: villages.attacksReadAt,
          callId: defCalls.id,
          landed: seenAttacksLanded,
        })
        .from(villages)
        .innerJoin(accounts, eq(accounts.id, villages.accountId))
        .leftJoin(
          defCalls,
          and(
            eq(defCalls.groupId, villages.groupId),
            eq(defCalls.targetX, villages.x),
            eq(defCalls.targetY, villages.y),
            inArray(defCalls.status, ['draft', 'open']),
          ),
        )
        .where(
          and(
            eq(villages.groupId, group.id),
            eq(villages.underAttack, true),
            gt(villages.attacksReadAt, new Date(Date.now() - ATTACKS_FRESH_MS)),
            // The mark stays as the last page left it, so it is out of date once the
            // attacks seen have landed. That holds only when the mark was read with
            // them: one read later may stand for attacks sent in between, and the
            // village stays listed as landed for all that is known.
            sql`not (${seenAttacksLanded} and coalesce(${villages.attacksReadAt} <= ${villages.attackListReadAt}, false))`,
          ),
        )
        .orderBy(desc(villages.attacksReadAt), villages.name)
    ).map((row) => ({ ...row, readAt: row.readAt!.toISOString() }))
    if (group.role === 'member') return c.json<GroupStatus>({ underAttack, mine })

    const onGameworld = eq(mapVillages.gameworldId, group.gameworldId)
    const [members] = await db
      .select({ total: count() })
      .from(memberships)
      .where(eq(memberships.groupId, group.id))
    const synced = await db
      .select({
        name: accounts.name,
        travianPlayerId: accounts.travianPlayerId,
        villages: count(villages.id),
      })
      .from(accounts)
      .leftJoin(villages, eq(villages.accountId, accounts.id))
      .where(eq(accounts.groupId, group.id))
      .groupBy(accounts.id)
      .orderBy(accounts.name)
    const playerIds = synced.map((account) => account.travianPlayerId)
    const onMap = playerIds.length
      ? await db
          .select({
            travianPlayerId: mapVillages.travianPlayerId,
            allianceId: mapVillages.travianAllianceId,
            population: sum(mapVillages.population).mapWith(Number),
          })
          .from(mapVillages)
          .where(and(onGameworld, inArray(mapVillages.travianPlayerId, playerIds)))
          .groupBy(mapVillages.travianPlayerId, mapVillages.travianAllianceId)
      : []

    const [alliance] = group.allianceId
      ? await db
          .select({
            tag: max(mapVillages.allianceTag),
            players: countDistinct(mapVillages.travianPlayerId),
            villages: count(),
            population: sum(mapVillages.population).mapWith(Number),
          })
          .from(mapVillages)
          .where(and(onGameworld, eq(mapVillages.travianAllianceId, group.allianceId)))
      : []

    const left = await db
      .select({
        id: allianceDepartures.id,
        player: allianceDepartures.playerName,
        travianPlayerId: allianceDepartures.travianPlayerId,
        joined: allianceDepartures.joinedAllianceTag,
        gone: allianceDepartures.goneFromMap,
        seenAt: allianceDepartures.seenAt,
      })
      .from(allianceDepartures)
      .where(and(eq(allianceDepartures.groupId, group.id), isNull(allianceDepartures.handledAt)))
      .orderBy(allianceDepartures.playerName, allianceDepartures.id)
    const playing = left.length
      ? await db
          .select({ travianPlayerId: accounts.travianPlayerId, user: users.discordUsername })
          .from(accounts)
          .innerJoin(accountUsers, eq(accountUsers.accountId, accounts.id))
          .innerJoin(users, eq(users.id, accountUsers.userId))
          .where(
            and(
              eq(accounts.groupId, group.id),
              inArray(
                accounts.travianPlayerId,
                left.map((departure) => departure.travianPlayerId),
              ),
            ),
          )
          .orderBy(users.discordUsername)
      : []

    return c.json<GroupStatus>({
      departures: left.map(({ travianPlayerId, seenAt, ...departure }) => ({
        ...departure,
        seenAt: seenAt.toISOString(),
        users: playing
          .filter((account) => account.travianPlayerId === travianPlayerId)
          .map((account) => account.user),
      })),
      coverage: {
        members: members!.total,
        accounts: synced.map((account) => ({
          name: account.name,
          villages: account.villages,
          population:
            onMap.find((player) => player.travianPlayerId === account.travianPlayerId)
              ?.population ?? 0,
        })),
        alliance: alliance?.players
          ? {
              ...alliance,
              id: group.allianceId!,
              tag: alliance.tag ?? '',
              syncedPlayers: onMap.filter((player) => player.allianceId === group.allianceId).length,
            }
          : null,
      },
      underAttack,
      mine,
    })
  })
  .get('/groups/:groupId/troops', async (c) => {
    const user = c.get('user')
    const group = await groupOf(user.id, Number(c.req.param('groupId')))
    if (!group) return c.json({ error: NOT_IN_GROUP }, 403)
    const mine = new Set(
      (
        await db
          .select({ accountId: accountUsers.accountId })
          .from(accountUsers)
          .where(and(eq(accountUsers.userId, user.id), eq(accountUsers.groupId, group.id)))
      ).map((row) => row.accountId),
    )
    const rows = await db
      .select({
        accountId: accounts.id,
        account: accounts.name,
        name: villages.name,
        x: villages.x,
        y: villages.y,
        units: villages.troops,
        readAt: villages.troopsReadAt,
        partial: villages.troopsPartial,
      })
      .from(villages)
      .innerJoin(accounts, eq(accounts.id, villages.accountId))
      .where(eq(villages.groupId, group.id))
      .orderBy(accounts.name, accounts.id, villages.name, villages.id)
    const shown = new Map<number, GroupTroops['accounts'][number]>()
    for (const { accountId, account, units, readAt, partial, ...village } of rows) {
      // What troops somebody has is for them and for those who lead the defense.
      if (group.role === 'member' && !mine.has(accountId)) continue
      if (!shown.has(accountId)) {
        shown.set(accountId, { account, mine: mine.has(accountId), villages: [] })
      }
      shown.get(accountId)!.villages.push({
        ...village,
        troops:
          units && readAt
            ? { units, upkeep: upkeepOf(units) ?? 0, readAt: readAt.toISOString(), partial }
            : null,
      })
    }
    return c.json<GroupTroops>({ accounts: [...shown.values()] })
  })
  .get('/groups/:groupId/force', async (c) => {
    const group = await groupOf(c.get('user').id, Number(c.req.param('groupId')))
    if (!group) return c.json({ error: NOT_IN_GROUP }, 403)
    if (group.role === 'member') return c.json({ error: NOT_LEADER }, 403)
    const kept = await db
      .select({
        villageId: villageTroopDays.villageId,
        day: villageTroopDays.day,
        troops: villageTroopDays.troops,
      })
      .from(villageTroopDays)
      .where(eq(villageTroopDays.groupId, group.id))
      .orderBy(villageTroopDays.day)
    return c.json<GroupForce>({ days: forceByDay(kept, new Date().toISOString().slice(0, 10)) })
  })
  .get('/groups/:groupId/tools/inactive', async (c) => {
    const group = await groupOf(c.get('user').id, Number(c.req.param('groupId')))
    if (!group) return c.json({ error: NOT_IN_GROUP }, 403)
    const asked = (name: string, low: number, high: number) => {
      const value = c.req.query(name)?.trim() ? Number(c.req.query(name)) : NaN
      return Number.isInteger(value) && value >= low && value <= high ? value : null
    }
    const x = asked('x', -MAX_COORDINATE, MAX_COORDINATE)
    const y = asked('y', -MAX_COORDINATE, MAX_COORDINATE)
    const within = asked('distance', 1, MAX_FINDER_DISTANCE)
    const days = asked('days', 1, MAX_INACTIVE_DAYS)
    if (x === null || y === null) {
      return c.json({ error: 'Those are not coordinates on the map.' }, 400)
    }
    if (within === null) {
      return c.json({ error: `Give the distance in fields, from 1 to ${MAX_FINDER_DISTANCE}.` }, 400)
    }
    if (days === null) {
      return c.json({ error: `Give the days as a whole number, from 1 to ${MAX_INACTIVE_DAYS}.` }, 400)
    }

    // The database stamped these times, so its clock is the one to count days by.
    const wholeDaysSince = (instant: unknown) =>
      sql<number>`floor(extract(epoch from now() - ${instant}) / 86400)`.mapWith(Number)
    const onGameworld = eq(mapPlayers.gameworldId, group.gameworldId)
    const [watched] = await db
      .select({ days: wholeDaysSince(min(mapPlayers.firstSeenAt)) })
      .from(mapPlayers)
      .where(onGameworld)
    // A straight line, which ignores that the map wraps around at its edges.
    const distance = sql<number>`sqrt(power(${mapVillages.x} - ${x}, 2) + power(${mapVillages.y} - ${y}, 2))`
    const villages = await db
      .select({
        x: mapVillages.x,
        y: mapVillages.y,
        name: mapVillages.name,
        player: mapVillages.playerName,
        alliance: mapVillages.allianceTag,
        population: mapVillages.population,
        playerPopulation: mapPlayers.population,
        distance: distance.mapWith(Number),
        inactiveDays: wholeDaysSince(mapPlayers.grewAt),
      })
      .from(mapVillages)
      .innerJoin(
        mapPlayers,
        and(
          eq(mapPlayers.gameworldId, mapVillages.gameworldId),
          eq(mapPlayers.travianPlayerId, mapVillages.travianPlayerId),
        ),
      )
      .where(
        and(
          onGameworld,
          lte(mapPlayers.grewAt, sql`now() - make_interval(days => ${days})`),
          sql`${distance} <= ${within}`,
          ne(mapVillages.travianPlayerId, NATARS_PLAYER_ID),
          group.allianceId
            ? or(
                isNull(mapVillages.travianAllianceId),
                ne(mapVillages.travianAllianceId, group.allianceId),
              )
            : undefined,
        ),
      )
      .orderBy(distance, mapVillages.x, mapVillages.y)
      .limit(MAX_FOUND)
    return c.json<InactiveVillages>({ watchedDays: watched?.days ?? 0, villages })
  })
  .post('/groups/:groupId/departures/:departureId/handled', async (c) => {
    const user = c.get('user')
    const group = await groupOf(user.id, Number(c.req.param('groupId')))
    if (!group) return c.json({ error: NOT_IN_GROUP }, 403)
    if (group.role === 'member') return c.json({ error: NOT_LEADER }, 403)
    const departureId = Number(c.req.param('departureId'))
    const [departure] = Number.isInteger(departureId)
      ? await db
          .select({ id: allianceDepartures.id })
          .from(allianceDepartures)
          .where(and(eq(allianceDepartures.id, departureId), eq(allianceDepartures.groupId, group.id)))
      : []
    if (!departure) return c.json({ error: 'There is no such notice in this group.' }, 404)
    // Whoever handled it first stays on record when two leaders press at once.
    await db
      .update(allianceDepartures)
      .set({ handledByUserId: user.id, handledAt: new Date() })
      .where(and(eq(allianceDepartures.id, departure.id), isNull(allianceDepartures.handledAt)))
    return c.body(null, 204)
  })
  .put('/groups/:groupId/alliance', async (c) => {
    const group = await groupOf(c.get('user').id, Number(c.req.param('groupId')))
    if (!group) return c.json({ error: NOT_IN_GROUP }, 403)
    if (group.role !== 'admin') {
      return c.json({ error: 'Only an admin of the group can choose its alliance.' }, 403)
    }
    const body = (await c.req.json().catch(() => null)) as { allianceId?: unknown } | null
    const allianceId = body?.allianceId
    const known =
      allianceId === null ||
      (await alliancesOn(group.gameworldId)).some((alliance) => alliance.id === allianceId)
    if (!known) return c.json({ error: 'That alliance is not on the map of this gameworld.' }, 400)
    await db
      .update(groups)
      .set({ travianAllianceId: allianceId as number | null })
      .where(eq(groups.id, group.id))
    return c.body(null, 204)
  })
  .get('/groups/:groupId/settings', async (c) => {
    const group = await groupOf(c.get('user').id, Number(c.req.param('groupId')))
    if (!group) return c.json({ error: NOT_IN_GROUP }, 403)
    if (group.role !== 'admin') return c.json({ error: NOT_ADMIN }, 403)
    const people = await db
      .select({
        userId: users.id,
        name: users.discordUsername,
        discordRole: memberships.role,
        givenRole: memberships.givenRole,
        defender: memberships.defender,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.groupId, group.id))
      .orderBy(users.discordUsername, users.id)
    return c.json({
      allianceId: group.allianceId,
      alliances: await alliancesOn(group.gameworldId),
      defChannelId: group.defChannelId,
      pingDistance: group.pingDistance,
      scoutChannelId: group.scoutChannelId,
      channels: guildOptions(group.guildId)?.channels ?? null,
      people,
    } as GroupSettings)
  })
  .put('/groups/:groupId/def-calls', async (c) => {
    const group = await groupOf(c.get('user').id, Number(c.req.param('groupId')))
    if (!group) return c.json({ error: NOT_IN_GROUP }, 403)
    if (group.role !== 'admin') return c.json({ error: NOT_ADMIN }, 403)
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const { defChannelId, pingDistance } = body ?? {}
    // The channel the group already has stays valid while the bot cannot see the server.
    const channelIsKnown =
      defChannelId === group.defChannelId ||
      guildOptions(group.guildId)?.channels.some((channel) => channel.id === defChannelId)
    if (!channelIsKnown) {
      return c.json({ error: "Pick a channel from the group's Discord server." }, 400)
    }
    const distance = Number.isInteger(pingDistance) ? (pingDistance as number) : 0
    if (distance < 1 || distance > MAX_PING_DISTANCE) {
      return c.json({ error: `Give the distance in fields, from 1 to ${MAX_PING_DISTANCE}.` }, 400)
    }
    await db
      .update(groups)
      .set({ defChannelId: defChannelId as string, pingDistance: distance })
      .where(eq(groups.id, group.id))
    return c.body(null, 204)
  })
  .put('/groups/:groupId/scouting', async (c) => {
    const group = await groupOf(c.get('user').id, Number(c.req.param('groupId')))
    if (!group) return c.json({ error: NOT_IN_GROUP }, 403)
    if (group.role !== 'admin') return c.json({ error: NOT_ADMIN }, 403)
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const scoutChannelId = body?.scoutChannelId
    const channelIsKnown =
      scoutChannelId === group.scoutChannelId ||
      guildOptions(group.guildId)?.channels.some((channel) => channel.id === scoutChannelId)
    if (!channelIsKnown) {
      return c.json({ error: "Pick a channel from the group's Discord server." }, 400)
    }
    await db
      .update(groups)
      .set({ scoutChannelId: scoutChannelId as string })
      .where(eq(groups.id, group.id))
    return c.body(null, 204)
  })
  .put('/groups/:groupId/people/:userId/defender', async (c) => {
    const group = await groupOf(c.get('user').id, Number(c.req.param('groupId')))
    if (!group) return c.json({ error: NOT_IN_GROUP }, 403)
    if (group.role !== 'admin') return c.json({ error: NOT_ADMIN }, 403)
    const userId = Number(c.req.param('userId'))
    const body = (await c.req.json().catch(() => null)) as { defender?: unknown } | null
    if (typeof body?.defender !== 'boolean') {
      return c.json({ error: 'Say whether the person is a defender.' }, 400)
    }
    const changed = Number.isInteger(userId)
      ? await db
          .update(memberships)
          .set({ defender: body.defender })
          .where(and(eq(memberships.groupId, group.id), eq(memberships.userId, userId)))
          .returning({ userId: memberships.userId })
      : []
    if (changed.length === 0) return c.json({ error: NOT_A_MEMBER }, 404)
    return c.body(null, 204)
  })
  .put('/groups/:groupId/people/:userId/role', async (c) => {
    const group = await groupOf(c.get('user').id, Number(c.req.param('groupId')))
    if (!group) return c.json({ error: NOT_IN_GROUP }, 403)
    if (group.role !== 'admin') return c.json({ error: NOT_ADMIN }, 403)
    const userId = Number(c.req.param('userId'))
    // An admin by a role given here would otherwise be one click from locking themself out.
    if (userId === c.get('user').id) {
      return c.json({ error: 'You cannot change your own role.' }, 400)
    }
    const body = (await c.req.json().catch(() => null)) as { role?: unknown } | null
    const role = body?.role
    if (role !== null && role !== 'def_leader' && role !== 'admin') {
      return c.json({ error: 'That is not a role that can be added.' }, 400)
    }
    const changed = Number.isInteger(userId)
      ? await db
          .update(memberships)
          .set({ givenRole: role })
          .where(and(eq(memberships.groupId, group.id), eq(memberships.userId, userId)))
          .returning({ userId: memberships.userId })
      : []
    if (changed.length === 0) return c.json({ error: NOT_A_MEMBER }, 404)
    return c.body(null, 204)
  })
  .get('/discord/guilds', async (c) => {
    const user = c.get('user')
    if (!user.canCreateGroups) return c.json({ error: NO_RIGHT }, 403)
    const manageable = []
    for (const guild of botGuilds()) {
      if (await canManage(guild.id, user)) manageable.push(guild)
    }
    return c.json({ guilds: manageable, inviteUrl: botInviteUrl })
  })
  .get('/discord/guilds/:guildId/options', async (c) => {
    const guildId = c.req.param('guildId')
    const user = c.get('user')
    if (!user.canCreateGroups) return c.json({ error: NO_RIGHT }, 403)
    if (!(await canManage(guildId, user))) return c.json({ error: NOT_MANAGER }, 403)
    return c.json(guildOptions(guildId))
  })
  .post('/groups', async (c) => {
    const user = c.get('user')
    if (!user.canCreateGroups) return c.json({ error: NO_RIGHT }, 403)
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const text = (key: string) => {
      const value = body?.[key]
      return typeof value === 'string' ? value.trim() : ''
    }
    const name = text('name')
    const guildId = text('guildId')
    const defChannelId = text('defChannelId')
    const scoutChannelId = text('scoutChannelId')
    const host = text('gameworld')
    const gameworld = URL.canParse(host)
      ? gameworldFromUrl(host)
      : gameworldFromUrl(`https://${host}`)

    if (!name) return c.json({ error: 'Give the group a name.' }, 400)
    if (!gameworld) {
      return c.json(
        { error: 'That is not a gameworld address. It looks like ts8.x1.europe.travian.com.' },
        400,
      )
    }
    if (!(await canManage(guildId, user))) return c.json({ error: NOT_MANAGER }, 403)
    const channels = guildOptions(guildId)?.channels ?? []
    if (![defChannelId, scoutChannelId].every((id) => channels.some((channel) => channel.id === id))) {
      return c.json({ error: 'Pick the channels from that Discord server.' }, 400)
    }

    const [world] = await db
      .insert(gameworlds)
      .values(gameworld)
      .onConflictDoUpdate({ target: gameworlds.host, set: { speed: gameworld.speed } })
      .returning({ id: gameworlds.id })
    const [existing] = await db
      .select({ id: groups.id })
      .from(groups)
      .where(and(eq(groups.discordGuildId, guildId), eq(groups.gameworldId, world!.id)))
    if (existing) {
      return c.json({ error: 'This Discord server already has a group on that gameworld.' }, 409)
    }
    const [group] = await db
      .insert(groups)
      .values({
        gameworldId: world!.id,
        name,
        discordGuildId: guildId,
        defChannelId,
        scoutChannelId,
      })
      .returning({ id: groups.id })

    void importStaleMaps()
    const conflicts = await syncMemberships(user)
    return c.json({ id: group!.id, conflicts }, 201)
  })
