import type { GroupStatus } from '@testudo/protocol'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import {
  accounts,
  accountUsers,
  allianceDepartures,
  gameworlds,
  groups,
  mapVillages,
  memberships,
  users,
} from './db/schema.ts'
import { importMap } from './map/import.ts'
import { signIn } from './test/sign-in.ts'

vi.mock('./discord.ts', () => ({ guildMember: async () => null }))

const run = crypto.randomUUID().slice(0, 8)
const host = `t${run}.x1.europe.travian.com`
const admin = { id: `admin-${run}`, username: 'admin' }
const leader = { id: `leader-${run}`, username: 'leader' }
const plain = { id: `plain-${run}`, username: 'plain' }
const outsider = { id: `outsider-${run}`, username: 'outsider' }
const everyone = [admin, leader, plain, outsider]
const sessions: Record<string, string> = {}
const ids: Record<string, number> = {}
let gameworld: { id: number; host: string }
let groupId: number

const WALL = 7
const GATE = 9
type Player = [id: number, name: string, allianceId: number, tag: string]
const aldric: Player = [101, 'Aldric', WALL, 'WALL']
const bera: Player = [102, 'Bera', WALL, 'WALL']
const cassian: Player = [103, 'Cassian', WALL, 'WALL']
const dagny: Player = [104, 'Dagny', GATE, 'GATE']
const edda: Player = [105, 'Edda', WALL, 'WALL']
const to = ([id, name]: Player, allianceId: number, tag: string): Player => [id, name, allianceId, tag]

// What the game's map export holds on a night when these are its players, each
// with one village.
async function importNight(players: Player[]) {
  const lines = players.map(
    ([id, name, allianceId, tag]) =>
      `INSERT INTO \`x_world\` VALUES (${id},${id},0,1,${id},'Village',${id},'${name}',${allianceId},'${tag}',50,NULL,TRUE,NULL,NULL,NULL);`,
  )
  vi.stubGlobal('fetch', vi.fn(async () => new Response(lines.join('\n'))))
  await importMap(gameworld)
  vi.unstubAllGlobals()
}

const status = async (user: { id: string }) =>
  (await (
    await app.request(`/api/groups/${groupId}/status`, { headers: { cookie: sessions[user.id]! } })
  ).json()) as GroupStatus
const left = async (user: { id: string } = admin) =>
  (await status(user)).departures!.map(({ player, joined, gone }) => ({ player, joined, gone }))
const handle = (user: { id: string }, departureId: number, group = groupId) =>
  app.request(`/api/groups/${group}/departures/${departureId}/handled`, {
    method: 'POST',
    headers: { cookie: sessions[user.id]! },
  })

beforeAll(async () => {
  for (const user of everyone) {
    sessions[user.id] = await signIn(user)
    const [row] = await db.select().from(users).where(eq(users.discordUserId, user.id))
    ids[user.id] = row!.id
  }
  const [world] = await db.insert(gameworlds).values({ host, speed: 1 }).returning()
  gameworld = world!
  const [group] = await db
    .insert(groups)
    .values({
      gameworldId: gameworld.id,
      name: 'Shield',
      discordGuildId: `guild-${run}`,
      defChannelId: 'c',
      scoutChannelId: 'c',
      travianAllianceId: WALL,
    })
    .returning()
  groupId = group!.id
  for (const [user, role] of [[admin, 'admin'], [leader, 'def_leader'], [plain, 'member']] as const) {
    await db
      .insert(memberships)
      .values({ groupId, gameworldId: gameworld.id, userId: ids[user.id]!, role })
  }
})

// Every test starts on the morning after a night when four players were in WALL.
beforeEach(async () => {
  await db.delete(allianceDepartures).where(eq(allianceDepartures.groupId, groupId))
  await db.delete(mapVillages).where(eq(mapVillages.gameworldId, gameworld.id))
  await importNight([aldric, bera, cassian, dagny, edda])
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  for (const user of everyone) await db.delete(users).where(eq(users.discordUserId, user.id))
  await db.$client.end()
})

test('nobody has left on the first night, nor on a night when the alliance is as it was', async () => {
  expect(await left()).toEqual([])
  await importNight([aldric, bera, cassian, dagny, edda])
  expect(await left()).toEqual([])
})

test('the leaders are told who left the alliance overnight, and where the map shows them now', async () => {
  const before = Date.now()
  await importNight([aldric, to(bera, GATE, 'GATE'), to(cassian, 0, ''), dagny])

  expect(await left(admin)).toEqual([
    { player: 'Bera', joined: 'GATE', gone: false },
    { player: 'Cassian', joined: null, gone: false },
    // Not on the map any more: the account was deleted.
    { player: 'Edda', joined: null, gone: true },
  ])
  expect(await left(leader)).toEqual(await left(admin))
  const [first] = (await status(admin)).departures!
  expect(Date.parse(first!.seenAt)).toBeGreaterThanOrEqual(before - 1000)
})

test('who left is told to def leaders and admins only', async () => {
  await importNight([aldric, cassian, dagny, edda])

  expect(await status(plain)).not.toHaveProperty('departures')
  expect((await status(leader)).departures).toHaveLength(1)
})

test('a player who left is told of once, and not again on every night after', async () => {
  await importNight([aldric, cassian, dagny, edda])
  await importNight([aldric, cassian, dagny, edda])
  await importNight([aldric, cassian, dagny, edda])

  expect(await left()).toEqual([{ player: 'Bera', joined: null, gone: true }])
})

test('once a leader has handled it, no leader sees it any more', async () => {
  await importNight([aldric, to(bera, GATE, 'GATE'), dagny, edda])
  const [bera2, cassian2] = (await status(leader)).departures!
  expect([bera2!.player, cassian2!.player]).toEqual(['Bera', 'Cassian'])

  expect((await handle(leader, bera2!.id)).status).toBe(204)

  expect(await left(admin)).toEqual([{ player: 'Cassian', joined: null, gone: true }])
  expect(await left(leader)).toEqual(await left(admin))
  const [row] = await db
    .select()
    .from(allianceDepartures)
    .where(eq(allianceDepartures.id, bera2!.id))
  expect(row).toMatchObject({ handledByUserId: ids[leader.id] })
  expect(row!.handledAt).not.toBeNull()

  // Two leaders who press at the same moment both did what they meant to.
  expect((await handle(admin, bera2!.id)).status).toBe(204)
  const [after] = await db
    .select()
    .from(allianceDepartures)
    .where(eq(allianceDepartures.id, bera2!.id))
  expect(after!.handledByUserId).toBe(ids[leader.id])

  // Handled is handled: the next night does not bring it back.
  await importNight([aldric, to(bera, GATE, 'GATE'), dagny, edda])
  expect(await left(admin)).toEqual([{ player: 'Cassian', joined: null, gone: true }])
})

test('only a def leader or an admin of the group can mark one as handled', async () => {
  await importNight([aldric, cassian, dagny, edda])
  const [bera2] = (await status(admin)).departures!

  expect((await handle(plain, bera2!.id)).status).toBe(403)
  expect((await handle(outsider, bera2!.id)).status).toBe(403)
  expect((await handle(admin, 999999999)).status).toBe(404)
  expect(await left()).toHaveLength(1)
})

test('a player who is back before anybody handled it is no longer told of', async () => {
  await importNight([aldric, to(bera, 0, ''), cassian, dagny, edda])
  expect(await left()).toEqual([{ player: 'Bera', joined: null, gone: false }])

  await importNight([aldric, bera, cassian, dagny, edda])
  expect(await left()).toEqual([])
})

test('a player who leaves, is handled, comes back and leaves again is told of again', async () => {
  await importNight([aldric, cassian, dagny, edda])
  await handle(admin, (await status(admin)).departures![0]!.id)
  await importNight([aldric, bera, cassian, dagny, edda])

  await importNight([aldric, to(bera, GATE, 'GATE'), cassian, dagny, edda])
  expect(await left()).toEqual([{ player: 'Bera', joined: 'GATE', gone: false }])
})

test('where a player went is brought up to date while nobody has handled it', async () => {
  await importNight([aldric, to(bera, 0, ''), cassian, dagny, edda])
  await importNight([aldric, to(bera, GATE, 'GATE'), cassian, dagny, edda])

  expect(await left()).toEqual([{ player: 'Bera', joined: 'GATE', gone: false }])
})

test('an alliance that is gone from the map did not lose its players one by one', async () => {
  await importNight([to(aldric, 0, ''), to(bera, GATE, 'GATE'), dagny])
  expect(await left()).toEqual([])
})

test('a group that is not linked to an alliance is told of nobody', async () => {
  await db.update(groups).set({ travianAllianceId: null }).where(eq(groups.id, groupId))
  await importNight([aldric, dagny])
  await db.update(groups).set({ travianAllianceId: WALL }).where(eq(groups.id, groupId))

  expect(await left()).toEqual([])
})

test('the leaders are told who in Testudo plays the account that left', async () => {
  const [account] = await db
    .insert(accounts)
    .values({ groupId, travianPlayerId: 102, name: 'Bera' })
    .returning()
  await db.insert(accountUsers).values([
    { groupId, accountId: account!.id, userId: ids[plain.id]! },
    { groupId, accountId: account!.id, userId: ids[leader.id]! },
  ])
  await importNight([aldric, dagny, edda])

  const told = (await status(admin)).departures!
  expect(told.map(({ player, users }) => ({ player, users }))).toEqual([
    { player: 'Bera', users: ['leader', 'plain'] },
    { player: 'Cassian', users: [] },
  ])
  await db.delete(accountUsers).where(eq(accountUsers.accountId, account!.id))
  await db.delete(accounts).where(eq(accounts.id, account!.id))
})
