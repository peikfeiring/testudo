import type { GroupStatus } from '@testudo/protocol'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import { accounts, gameworlds, groups, mapVillages, memberships, users, villages } from './db/schema.ts'
import { signIn } from './test/sign-in.ts'

vi.mock('./discord.ts', () => ({ guildMember: async () => null }))

const run = crypto.randomUUID().slice(0, 8)
const host = `t${run}.x1.europe.travian.com`
const member = { id: `member-${run}`, username: 'member' }
const other = { id: `other-${run}`, username: 'other' }
const outsider = { id: `outsider-${run}`, username: 'outsider' }
const sessions: Record<string, string> = {}
let worldId: number
let groupId: number

const status = (user: { id: string }, id = groupId) =>
  app.request(`/api/groups/${id}/status`, { headers: { cookie: sessions[user.id]! } })
const read = async () => (await (await status(member)).json()) as GroupStatus

const onMap = (x: number, playerId: number, playerName: string, allianceId: number, tag: string, population: number) =>
  db.insert(mapVillages).values({
    gameworldId: worldId,
    x,
    y: 0,
    name: `Village ${x}`,
    travianPlayerId: playerId,
    playerName,
    travianAllianceId: allianceId,
    allianceTag: tag,
    population,
  })
async function sync(playerId: number, name: string, villageCount: number) {
  const [account] = await db.insert(accounts).values({ groupId, travianPlayerId: playerId, name }).returning()
  for (let n = 0; n < villageCount; n++) {
    await db
      .insert(villages)
      .values({ groupId, accountId: account!.id, travianVillageId: playerId * 10 + n, name: 'v', x: n, y: playerId })
  }
}

beforeAll(async () => {
  for (const user of [member, other, outsider]) sessions[user.id] = await signIn(user)
  const [world] = await db.insert(gameworlds).values({ host, speed: 1 }).returning()
  worldId = world!.id
  const [group] = await db
    .insert(groups)
    .values({ gameworldId: worldId, name: 'Shield', discordGuildId: `guild-${run}`, defChannelId: 'c' })
    .returning()
  groupId = group!.id
  for (const user of [member, other]) {
    const [row] = await db.select().from(users).where(eq(users.discordUserId, user.id))
    await db.insert(memberships).values({ groupId, gameworldId: worldId, userId: row!.id, role: 'member' })
  }
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  for (const user of [member, other, outsider]) {
    await db.delete(users).where(eq(users.discordUserId, user.id))
  }
  await db.$client.end()
})

test('a group with nothing synced reports its members and no alliance', async () => {
  expect(await read()).toEqual({ members: 2, accounts: [], alliance: null })
})

test('only members of the group see its status', async () => {
  expect((await status(outsider)).status).toBe(403)
  expect((await status(member, 999999999)).status).toBe(403)
  expect((await app.request(`/api/groups/${groupId}/status`)).status).toBe(401)
})

test('synced accounts come with their villages and their population on the map', async () => {
  // Alliance 7 has three players on the map, two of them synced. Alliance 9 has one, synced.
  await onMap(1, 101, 'Aldric', 7, 'WALL', 300)
  await onMap(2, 101, 'Aldric', 7, 'WALL', 200)
  await onMap(3, 102, 'Bera', 7, 'WALL', 150)
  await onMap(4, 103, 'Cassian', 7, 'WALL', 50)
  await onMap(5, 104, 'Dagny', 9, 'GATE', 400)
  await onMap(6, 105, 'Edda', 0, '', 80)
  await sync(101, 'Aldric', 2)
  await sync(102, 'Bera', 1)
  await sync(104, 'Dagny', 0)
  await sync(105, 'Edda', 1)
  await sync(999, 'Not on the map yet', 1)

  expect(await read()).toEqual({
    members: 2,
    accounts: [
      { name: 'Aldric', villages: 2, population: 500 },
      { name: 'Bera', villages: 1, population: 150 },
      { name: 'Dagny', villages: 0, population: 400 },
      { name: 'Edda', villages: 1, population: 80 },
      { name: 'Not on the map yet', villages: 1, population: 0 },
    ],
    alliance: { tag: 'WALL', players: 3, villages: 4, population: 700, syncedPlayers: 2 },
  })
})
