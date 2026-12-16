import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { db } from './db/client.ts'
import { gameworlds, mapPlayerDays } from './db/schema.ts'
import { importMap } from './map/import.ts'

const host = `t${crypto.randomUUID().slice(0, 8)}.x1.europe.travian.com`
let gameworld: { id: number; host: string }

type Village = { x: number; player: number; population: number; alliance?: [number, string] }

// What the game's map export holds on a night when these are its villages.
async function importNight(villages: Village[]) {
  const lines = villages.map(
    ({ x, player, population, alliance: [allianceId, tag] = [0, ''] }, index) =>
      `INSERT INTO \`x_world\` VALUES (${index + 1},${x},0,1,${index + 1},'V${x}',${player},'P${player}',${allianceId},'${tag}',${population},NULL,TRUE,NULL,NULL,NULL);`,
  )
  vi.stubGlobal('fetch', vi.fn(async () => new Response(lines.join('\n'))))
  await importMap(gameworld)
  vi.unstubAllGlobals()
}

// Moves every night kept so far one day back, as if the next import were a day later.
const aDayPasses = () =>
  db
    .update(mapPlayerDays)
    .set({ day: sql`${mapPlayerDays.day} - 1` })
    .where(eq(mapPlayerDays.gameworldId, gameworld.id))

// The nights kept of a player, oldest first, as how many days ago each was.
const nightsOf = (player: number) =>
  db
    .select({
      daysAgo: sql<number>`(now() at time zone 'utc')::date - ${mapPlayerDays.day}`.mapWith(Number),
      population: mapPlayerDays.population,
      villages: mapPlayerDays.villages,
      allianceId: mapPlayerDays.travianAllianceId,
      allianceTag: mapPlayerDays.allianceTag,
    })
    .from(mapPlayerDays)
    .where(
      sql`${mapPlayerDays.gameworldId} = ${gameworld.id} and ${mapPlayerDays.travianPlayerId} = ${player}`,
    )
    .orderBy(mapPlayerDays.day)

beforeAll(async () => {
  const [world] = await db.insert(gameworlds).values({ host, speed: 1 }).returning()
  gameworld = world!
})

beforeEach(async () => {
  await db.delete(mapPlayerDays).where(eq(mapPlayerDays.gameworldId, gameworld.id))
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  await db.$client.end()
})

test('an import keeps what every player had that night, over all their villages', async () => {
  await importNight([
    { x: 1, player: 11, population: 100, alliance: [7, 'WALL'] },
    { x: 2, player: 11, population: 250, alliance: [7, 'WALL'] },
    { x: 3, player: 12, population: 40 },
  ])

  expect(await nightsOf(11)).toEqual([
    { daysAgo: 0, population: 350, villages: 2, allianceId: 7, allianceTag: 'WALL' },
  ])
  expect(await nightsOf(12)).toEqual([
    { daysAgo: 0, population: 40, villages: 1, allianceId: null, allianceTag: null },
  ])
})

test('every night is kept beside the ones before it', async () => {
  await importNight([{ x: 1, player: 11, population: 100, alliance: [7, 'WALL'] }])
  await aDayPasses()
  await importNight([{ x: 1, player: 11, population: 130, alliance: [7, 'WALL'] }])
  await aDayPasses()
  await importNight([{ x: 1, player: 11, population: 90, alliance: [8, 'GATE'] }])

  expect(await nightsOf(11)).toEqual([
    { daysAgo: 2, population: 100, villages: 1, allianceId: 7, allianceTag: 'WALL' },
    { daysAgo: 1, population: 130, villages: 1, allianceId: 7, allianceTag: 'WALL' },
    { daysAgo: 0, population: 90, villages: 1, allianceId: 8, allianceTag: 'GATE' },
  ])
})

test('a player who is gone from the map keeps the nights they were on it', async () => {
  await importNight([
    { x: 1, player: 11, population: 100 },
    { x: 2, player: 12, population: 40 },
  ])
  await aDayPasses()
  await importNight([{ x: 1, player: 11, population: 100 }])

  expect(await nightsOf(12)).toMatchObject([{ daysAgo: 1, population: 40 }])
})

test('a second import on the same day takes the place of the first', async () => {
  await importNight([
    { x: 1, player: 11, population: 100 },
    { x: 2, player: 12, population: 40 },
  ])
  await importNight([{ x: 1, player: 11, population: 105 }])

  expect(await nightsOf(11)).toMatchObject([{ daysAgo: 0, population: 105 }])
  expect(await nightsOf(12)).toEqual([])
})
