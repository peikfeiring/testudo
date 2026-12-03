import { gameworldFromUrl } from '@testudo/parsers'
import type { GroupStatus } from '@testudo/protocol'
import { and, count, countDistinct, eq, inArray, sum } from 'drizzle-orm'
import { Hono } from 'hono'
import { sessionUser } from './auth.ts'
import { db } from './db/client.ts'
import { accounts, gameworlds, groups, mapVillages, memberships, villages } from './db/schema.ts'
import { botGuilds, botInviteUrl, guildMember, guildOptions } from './discord.ts'
import { importStaleMaps } from './map/import.ts'
import { syncMemberships } from './memberships.ts'

type SessionUser = NonNullable<Awaited<ReturnType<typeof sessionUser>>>

const canManage = async (guildId: string, user: SessionUser) =>
  (await guildMember(guildId, user.discordUserId))?.canManage ?? false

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
        role: memberships.role,
      })
      .from(memberships)
      .innerJoin(groups, eq(groups.id, memberships.groupId))
      .innerJoin(gameworlds, eq(gameworlds.id, groups.gameworldId))
      .where(eq(memberships.userId, user.id))
      .orderBy(groups.name)
    return c.json({ groups: mine, conflicts })
  })
  .get('/groups/:groupId/status', async (c) => {
    const groupId = Number(c.req.param('groupId'))
    const [group] = Number.isInteger(groupId)
      ? await db
          .select({ gameworldId: groups.gameworldId })
          .from(groups)
          .innerJoin(memberships, eq(memberships.groupId, groups.id))
          .where(and(eq(groups.id, groupId), eq(memberships.userId, c.get('user').id)))
      : []
    if (!group) return c.json({ error: 'You are not in that group.' }, 403)
    const onGameworld = eq(mapVillages.gameworldId, group.gameworldId)

    const [members] = await db
      .select({ total: count() })
      .from(memberships)
      .where(eq(memberships.groupId, groupId))
    const synced = await db
      .select({
        name: accounts.name,
        travianPlayerId: accounts.travianPlayerId,
        villages: count(villages.id),
      })
      .from(accounts)
      .leftJoin(villages, eq(villages.accountId, accounts.id))
      .where(eq(accounts.groupId, groupId))
      .groupBy(accounts.id)
      .orderBy(accounts.name)
    const playerIds = synced.map((account) => account.travianPlayerId)
    const onMap = playerIds.length
      ? await db
          .select({
            travianPlayerId: mapVillages.travianPlayerId,
            allianceId: mapVillages.travianAllianceId,
            tag: mapVillages.allianceTag,
            population: sum(mapVillages.population).mapWith(Number),
          })
          .from(mapVillages)
          .where(and(onGameworld, inArray(mapVillages.travianPlayerId, playerIds)))
          .groupBy(
            mapVillages.travianPlayerId,
            mapVillages.travianAllianceId,
            mapVillages.allianceTag,
          )
      : []

    // The map export gives players outside every alliance the alliance id 0.
    const syncedPerAlliance = new Map<number, { tag: string; syncedPlayers: number }>()
    for (const player of onMap) {
      if (!player.allianceId) continue
      const alliance = syncedPerAlliance.get(player.allianceId) ?? {
        tag: player.tag ?? '',
        syncedPlayers: 0,
      }
      alliance.syncedPlayers += 1
      syncedPerAlliance.set(player.allianceId, alliance)
    }
    const [largest] = [...syncedPerAlliance].sort((a, b) => b[1].syncedPlayers - a[1].syncedPlayers)
    const [totals] = largest
      ? await db
          .select({
            players: countDistinct(mapVillages.travianPlayerId),
            villages: count(),
            population: sum(mapVillages.population).mapWith(Number),
          })
          .from(mapVillages)
          .where(and(onGameworld, eq(mapVillages.travianAllianceId, largest[0])))
      : []

    return c.json<GroupStatus>({
      members: members!.total,
      accounts: synced.map((account) => ({
        name: account.name,
        villages: account.villages,
        population:
          onMap.find((player) => player.travianPlayerId === account.travianPlayerId)?.population ?? 0,
      })),
      alliance: largest && totals ? { ...largest[1], ...totals } : null,
    })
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
    const defLeaderRoleId = text('defLeaderRoleId') || null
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
    const options = guildOptions(guildId)
    const roleIsKnown =
      defLeaderRoleId === null || options?.roles.some((role) => role.id === defLeaderRoleId)
    if (!options?.channels.some((channel) => channel.id === defChannelId) || !roleIsKnown) {
      return c.json({ error: 'Pick a channel and a role from that Discord server.' }, 400)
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
        defLeaderRoleId,
      })
      .returning({ id: groups.id })

    void importStaleMaps()
    const conflicts = await syncMemberships(user)
    return c.json({ id: group!.id, conflicts }, 201)
  })
