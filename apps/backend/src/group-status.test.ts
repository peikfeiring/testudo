import type { GroupStatus } from '@testudo/protocol'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import {
  accounts,
  accountUsers,
  defCalls,
  gameworlds,
  groups,
  incomingAttacks,
  mapVillages,
  memberships,
  users,
  villages,
} from './db/schema.ts'
import { signIn } from './test/sign-in.ts'

vi.mock('./discord.ts', () => ({ guildMember: async () => null }))

const run = crypto.randomUUID().slice(0, 8)
const host = `t${run}.x1.europe.travian.com`
// The member is an admin of the group, the leader a def leader, the other one a plain member.
const member = { id: `member-${run}`, username: 'member' }
const leader = { id: `leader-${run}`, username: 'leader' }
const other = { id: `other-${run}`, username: 'other' }
const outsider = { id: `outsider-${run}`, username: 'outsider' }
const sessions: Record<string, string> = {}
let worldId: number
let groupId: number

const status = (user: { id: string }, id = groupId) =>
  app.request(`/api/groups/${id}/status`, { headers: { cookie: sessions[user.id]! } })
const read = async (user = member) => (await (await status(user)).json()) as GroupStatus
const alliance = async (user = member) => (await read(user)).coverage!.alliance
const choose = (user: { id: string }, allianceId: unknown) =>
  app.request(`/api/groups/${groupId}/alliance`, {
    method: 'PUT',
    headers: { cookie: sessions[user.id]!, 'content-type': 'application/json' },
    body: JSON.stringify({ allianceId }),
  })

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
  for (const user of [member, leader, other, outsider]) sessions[user.id] = await signIn(user)
  const [world] = await db.insert(gameworlds).values({ host, speed: 1 }).returning()
  worldId = world!.id
  const [group] = await db
    .insert(groups)
    .values({ gameworldId: worldId, name: 'Shield', discordGuildId: `guild-${run}`, defChannelId: 'c', scoutChannelId: 'c' })
    .returning()
  groupId = group!.id
  for (const [user, role] of [[member, 'admin'], [leader, 'def_leader'], [other, 'member']] as const) {
    const [row] = await db.select().from(users).where(eq(users.discordUserId, user.id))
    await db.insert(memberships).values({ groupId, gameworldId: worldId, userId: row!.id, role })
  }
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  for (const user of [member, leader, other, outsider]) {
    await db.delete(users).where(eq(users.discordUserId, user.id))
  }
  await db.$client.end()
})

test('a group with nothing synced reports its members and no alliance', async () => {
  expect(await read()).toEqual({
    departures: [],
    coverage: { members: 3, accounts: [], alliance: null },
    underAttack: [],
    mine: [],
  })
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

  const seen = (await read()).coverage!
  expect(seen.accounts).toEqual([
    { name: 'Aldric', villages: 2, population: 500 },
    { name: 'Bera', villages: 1, population: 150 },
    { name: 'Dagny', villages: 0, population: 400 },
    { name: 'Edda', villages: 1, population: 80 },
    { name: 'Not on the map yet', villages: 1, population: 0 },
  ])
  expect(seen.alliance).toBeNull()
})

test('a user is told when each of their own accounts was last read, and nobody else\'s', async () => {
  const readAt = new Date('2026-12-01T10:00:00Z')
  const [me] = await db.select().from(users).where(eq(users.discordUserId, other.id))
  const mine = await db.select().from(accounts).where(eq(accounts.groupId, groupId))
  const byName = (name: string) => mine.find((account) => account.name === name)!
  await db.insert(accountUsers).values([
    { groupId, accountId: byName('Aldric').id, userId: me!.id },
    { groupId, accountId: byName('Bera').id, userId: me!.id },
  ])
  await db.update(accounts).set({ villagesCapturedAt: readAt }).where(eq(accounts.id, byName('Aldric').id))

  expect((await read(other)).mine).toEqual([
    { account: 'Aldric', captures: { villages: readAt.toISOString() } },
    { account: 'Bera', captures: { villages: null } },
  ])
  expect((await read()).mine).toEqual([])
})

test('who has joined is told only to def leaders and admins, by a role from Discord or one added by hand', async () => {
  expect(await read(leader)).toHaveProperty('coverage')
  expect(await read(other)).toEqual({ underAttack: [], mine: expect.any(Array) })

  const [row] = await db.select().from(users).where(eq(users.discordUserId, other.id))
  const theirs = and(eq(memberships.groupId, groupId), eq(memberships.userId, row!.id))
  await db.update(memberships).set({ givenRole: 'def_leader' }).where(theirs)
  expect(await read(other)).toHaveProperty('coverage')
  await db.update(memberships).set({ givenRole: null }).where(theirs)
})

test('once an admin has chosen the alliance, the leaders see how much of it is synced', async () => {
  expect((await choose(member, 7)).status).toBe(204)
  const chosen = { id: 7, tag: 'WALL', players: 3, villages: 4, population: 700, syncedPlayers: 2 }
  expect(await alliance()).toEqual(chosen)
  expect(await alliance(leader)).toEqual(chosen)

  expect((await choose(member, 9)).status).toBe(204)
  expect(await alliance()).toMatchObject({ tag: 'GATE', players: 1, syncedPlayers: 1 })

  expect((await choose(member, null)).status).toBe(204)
  expect(await alliance()).toBeNull()
})

test('only an admin can choose, and only an alliance that is on the map', async () => {
  await choose(member, 7)
  expect((await choose(other, 9)).status).toBe(403)
  expect((await choose(outsider, 9)).status).toBe(403)
  for (const unknown of [12345, 0, '7', undefined]) {
    expect((await choose(member, unknown)).status).toBe(400)
  }
  expect(await alliance()).toMatchObject({ tag: 'WALL' })
})

test('an alliance that has left the map counts as none chosen', async () => {
  await choose(member, 9)
  await db
    .delete(mapVillages)
    .where(and(eq(mapVillages.gameworldId, worldId), eq(mapVillages.travianAllianceId, 9)))
  expect(await alliance()).toBeNull()
})

test('every member is told which villages are under attack, how fresh that is, and whether a call is out', async () => {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60 * 1000)
  const [account] = await db
    .insert(accounts)
    .values({ groupId, travianPlayerId: 777, name: 'Gunnar' })
    .returning()
  const village = (n: number, name: string, underAttack: boolean, attacksReadAt: Date | null) => ({
    groupId,
    accountId: account!.id,
    travianVillageId: 7770 + n,
    name,
    x: 50 + n,
    y: 50,
    underAttack,
    attacksReadAt,
  })
  await db.insert(villages).values([
    village(1, 'Raided', true, minutesAgo(30)),
    village(2, 'Besieged', true, minutesAgo(3)),
    village(3, 'Quiet', false, minutesAgo(3)),
    village(4, 'Long landed', true, minutesAgo(25 * 60)),
  ])
  const [call] = await db
    .insert(defCalls)
    .values({ groupId, targetX: 51, targetY: 50, landingAt: minutesAgo(-60), status: 'open' })
    .returning()
  await db
    .insert(defCalls)
    .values({ groupId, targetX: 52, targetY: 50, landingAt: minutesAgo(90), status: 'landed' })

  const expected = [
    { village: 'Besieged', x: 52, y: 50, account: 'Gunnar', readAt: expect.any(String), callId: null, landed: false },
    { village: 'Raided', x: 51, y: 50, account: 'Gunnar', readAt: expect.any(String), callId: call!.id, landed: false },
  ]
  expect((await read()).underAttack).toEqual(expected)
  expect((await read(other)).underAttack).toEqual(expected)

  await db.delete(defCalls).where(eq(defCalls.groupId, groupId))
  await db.delete(villages).where(eq(villages.accountId, account!.id))
  await db.delete(accounts).where(eq(accounts.id, account!.id))
})

test('a village whose seen attacks have landed leaves the list, or stays as unsure when a page marked it in between', async () => {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60 * 1000)
  const [account] = await db
    .insert(accounts)
    .values({ groupId, travianPlayerId: 778, name: 'Gunnar' })
    .returning()
  // Each village with when its rally point's attacks were read, when its mark was
  // last read, and when those attacks land.
  const listRead = minutesAgo(10)
  const attacked: [string, Date, Date, Date[]][] = [
    ['All landed', listRead, listRead, [minutesAgo(5), minutesAgo(2)]],
    ['One to come', listRead, listRead, [minutesAgo(2), minutesAgo(-20)]],
    // More may have been sent between the two readings, and nothing here tells.
    ['Marked in between', listRead, minutesAgo(6), [minutesAgo(5)]],
    ['Marked since', listRead, minutesAgo(1), [minutesAgo(5)]],
  ]
  for (const [index, [name, attackListReadAt, attacksReadAt, landings]] of attacked.entries()) {
    const at = { x: 60 + index, y: 60 }
    await db.insert(villages).values({
      groupId,
      accountId: account!.id,
      travianVillageId: 7780 + index,
      name,
      ...at,
      underAttack: true,
      attacksReadAt,
      attackListReadAt,
    })
    const [call] = await db
      .insert(defCalls)
      .values({ groupId, targetX: at.x, targetY: at.y, landingAt: landings[0]!, status: 'landed' })
      .returning()
    await db.insert(incomingAttacks).values(
      landings.map((landingAt) => ({
        groupId,
        defCallId: call!.id,
        targetX: at.x,
        targetY: at.y,
        originX: 1,
        originY: 1,
        landingAt,
        wave: 0,
      })),
    )
  }

  expect(
    (await read(other)).underAttack.map(({ village, landed }) => ({ village, landed })),
  ).toEqual([
    { village: 'Marked since', landed: false },
    { village: 'Marked in between', landed: true },
    { village: 'One to come', landed: false },
  ])

  await db.delete(incomingAttacks).where(eq(incomingAttacks.groupId, groupId))
  await db.delete(defCalls).where(eq(defCalls.groupId, groupId))
  await db.delete(villages).where(eq(villages.accountId, account!.id))
  await db.delete(accounts).where(eq(accounts.id, account!.id))
})
