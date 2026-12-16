import type { InactiveVillages } from '@testudo/protocol'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import { gameworlds, groups, mapPlayers, mapVillages, memberships, users } from './db/schema.ts'
import { importMap } from './map/import.ts'
import { signIn } from './test/sign-in.ts'

vi.mock('./discord.ts', () => ({ guildMember: async () => null }))

const run = crypto.randomUUID().slice(0, 8)
const host = `t${run}.x1.europe.travian.com`
const member = { id: `member-${run}`, username: 'member' }
const outsider = { id: `outsider-${run}`, username: 'outsider' }
const sessions: Record<string, string> = {}
let gameworld: { id: number; host: string }
let groupId: number

const WALL = 7
type Village = {
  x: number
  y?: number
  player: number
  name?: string
  population: number
  alliance?: number
}

// What the game's map export holds on a night when these are its villages.
async function importNight(villages: Village[]) {
  const lines = villages.map(
    ({ x, y = 0, player, name = `P${player}`, population, alliance = 0 }, index) =>
      `INSERT INTO \`x_world\` VALUES (${index + 1},${x},${y},1,${index + 1},'V${x}',${player},'${name}',${alliance},'${alliance ? 'TAG' : ''}',${population},NULL,TRUE,NULL,NULL,NULL);`,
  )
  vi.stubGlobal('fetch', vi.fn(async () => new Response(lines.join('\n'))))
  await importMap(gameworld)
  vi.unstubAllGlobals()
}

// Moves everything Testudo has seen of the gameworld's players this many days back.
const daysPass = (days: number) =>
  db
    .update(mapPlayers)
    .set({
      grewAt: sql`${mapPlayers.grewAt} - make_interval(days => ${days})`,
      firstSeenAt: sql`${mapPlayers.firstSeenAt} - make_interval(days => ${days})`,
    })
    .where(eq(mapPlayers.gameworldId, gameworld.id))

const find = (query: Record<string, unknown> = {}, user = member, group = groupId) =>
  app.request(
    `/api/groups/${group}/tools/inactive?${new URLSearchParams({ x: '0', y: '0', distance: '50', days: '3', ...query } as Record<string, string>)}`,
    { headers: { cookie: sessions[user.id]! } },
  )
const found = async (query: Record<string, unknown> = {}) =>
  (await (await find(query)).json()) as InactiveVillages
const names = async (query: Record<string, unknown> = {}) =>
  (await found(query)).villages.map((village) => village.name)

beforeAll(async () => {
  for (const user of [member, outsider]) sessions[user.id] = await signIn(user)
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
  const [row] = await db.select().from(users).where(eq(users.discordUserId, member.id))
  await db
    .insert(memberships)
    .values({ groupId, gameworldId: gameworld.id, userId: row!.id, role: 'member' })
})

beforeEach(async () => {
  await db.delete(mapPlayers).where(eq(mapPlayers.gameworldId, gameworld.id))
  await db.delete(mapVillages).where(eq(mapVillages.gameworldId, gameworld.id))
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  for (const user of [member, outsider]) {
    await db.delete(users).where(eq(users.discordUserId, user.id))
  }
  await db.$client.end()
})

test('a player whose population has not grown for the days asked is inactive, and one who grew is not', async () => {
  await importNight([
    { x: 1, player: 11, population: 100 },
    { x: 2, player: 12, population: 100 },
    // Catapulted: smaller than before, which is not the player's doing.
    { x: 3, player: 13, population: 100 },
  ])
  await daysPass(4)
  await importNight([
    { x: 1, player: 11, population: 101 },
    { x: 2, player: 12, population: 100 },
    { x: 3, player: 13, population: 80 },
  ])

  const result = await found()
  expect(result.villages).toEqual([
    { x: 2, y: 0, name: 'V2', player: 'P12', alliance: null, population: 100, playerPopulation: 100, distance: 2, inactiveDays: 4 },
    { x: 3, y: 0, name: 'V3', player: 'P13', alliance: null, population: 80, playerPopulation: 80, distance: 3, inactiveDays: 4 },
  ])
  expect(await names({ days: 5 })).toEqual([])
})

test('nobody is known to be inactive before Testudo has followed the gameworld that long, and it says how long that is', async () => {
  await importNight([{ x: 1, player: 11, population: 100 }])
  expect(await found()).toEqual({ watchedDays: 0, villages: [] })

  await daysPass(2)
  await importNight([{ x: 1, player: 11, population: 100 }])
  expect(await found()).toEqual({ watchedDays: 2, villages: [] })
  expect(await names({ days: 2 })).toEqual(['V1'])
})

test('a player with several villages is one player: growth in any of them counts, and so does a new village', async () => {
  await importNight([
    { x: 1, player: 11, population: 100 },
    { x: 2, player: 11, population: 100 },
    { x: 3, player: 12, population: 100 },
    { x: 5, player: 13, population: 100 },
    { x: 6, player: 13, population: 100 },
  ])
  await daysPass(4)
  await importNight([
    { x: 1, player: 11, population: 100 },
    { x: 2, player: 11, population: 130 },
    { x: 3, player: 12, population: 100 },
    { x: 4, player: 12, population: 2 },
    { x: 5, player: 13, population: 100 },
    { x: 6, player: 13, population: 100 },
  ])

  const result = await found()
  expect(result.villages.map(({ name, playerPopulation }) => ({ name, playerPopulation }))).toEqual([
    { name: 'V5', playerPopulation: 200 },
    { name: 'V6', playerPopulation: 200 },
  ])
})

test('the villages come nearest first, and none from further away than asked', async () => {
  await importNight([
    { x: 30, y: 40, player: 11, population: 100 },
    { x: -3, y: 4, player: 12, population: 100 },
    { x: 0, y: 51, player: 13, population: 100 },
    { x: 10, y: 0, player: 14, population: 100 },
  ])
  await daysPass(3)

  const result = await found()
  expect(result.villages.map(({ name, distance }) => ({ name, distance }))).toEqual([
    { name: 'V-3', distance: 5 },
    { name: 'V10', distance: 10 },
    { name: 'V30', distance: 50 },
  ])
  expect(await names({ distance: 9 })).toEqual(['V-3'])
  expect(await names({ x: 30, y: 40, distance: 1 })).toEqual(['V30'])
})

test("the group's own alliance and the Natars are left out", async () => {
  await importNight([
    { x: 1, player: 11, population: 100, alliance: WALL },
    { x: 2, player: 12, population: 100, alliance: 9 },
    // The game's own tribe holds the first player's place on every map, and never grows.
    { x: 3, player: 1, name: 'Natars', population: 100 },
    { x: 4, player: 13, population: 100 },
  ])
  await daysPass(3)

  expect((await found()).villages.map(({ name, alliance }) => ({ name, alliance }))).toEqual([
    { name: 'V2', alliance: 'TAG' },
    { name: 'V4', alliance: null },
  ])
})

test('a player who is gone from the map is forgotten, and starts anew if the name comes back', async () => {
  await importNight([{ x: 1, player: 11, population: 100 }])
  await daysPass(5)
  await importNight([{ x: 2, player: 12, population: 100 }])
  await importNight([
    { x: 1, player: 11, population: 100 },
    { x: 2, player: 12, population: 100 },
  ])

  expect(await names({ days: 1 })).toEqual([])
})

test('only members of the group can search, and only with a place, a distance and a number of days', async () => {
  expect((await find({}, outsider)).status).toBe(403)
  expect((await find({}, member, 999999999)).status).toBe(403)
  expect((await app.request(`/api/groups/${groupId}/tools/inactive?x=0&y=0`)).status).toBe(401)
  for (const wrong of [
    { x: 401 },
    { y: 'north' },
    { distance: 0 },
    { distance: 101 },
    { days: 0 },
    { days: 61 },
    { days: 1.5 },
  ]) {
    expect((await find(wrong)).status).toBe(400)
  }
})
