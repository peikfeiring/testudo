import type { GroupForce, GroupTroops } from '@testudo/protocol'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import {
  gameworlds,
  groups,
  mapVillages,
  memberships,
  users,
  villageTroopDays,
  villages,
} from './db/schema.ts'
import { signIn } from './test/sign-in.ts'

const run = crypto.randomUUID().slice(0, 8)
const GUILD = `guild-${run}`

// A made-up Discord server: everyone but the outsider is in it.
vi.mock('./discord.ts', () => ({
  guildMember: async (guildId: string, userId: string) =>
    guildId !== GUILD || userId.startsWith('outsider') ? null : { canManage: false },
}))

const host = `t${run}.x1.europe.travian.com`
const player = { id: `player-${run}`, username: 'player' }
const sitter = { id: `sitter-${run}`, username: 'sitter' }
const other = { id: `other-${run}`, username: 'other' }
const leader = { id: `leader-${run}`, username: 'leader' }
const outsider = { id: `outsider-${run}`, username: 'outsider' }
const everyone = [player, sitter, other, leader, outsider]
const sessions: Record<string, string> = {}
let groupId: number

const aldric = {
  name: 'Aldric',
  villages: [
    { id: 10, name: 'Hold', x: 1, y: 1, underAttack: false },
    { id: 11, name: 'Mill', x: 2, y: -3, underAttack: false },
  ],
}
const bera = { name: 'Bera', villages: [{ id: 20, name: 'Stonehold', x: 8, y: 8, underAttack: false }] }

const request = (user: { id: string }, method: string, path: string, body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { cookie: sessions[user.id]!, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const paste = (user: { id: string }, ownPlayer: typeof aldric, troops?: unknown) =>
  request(user, 'POST', '/ingest', { gameworld: host, ownPlayer, troops })
const troopsOf = async (user: { id: string }) =>
  ((await (await request(user, 'GET', `/groups/${groupId}/troops`)).json()) as GroupTroops).accounts
const stored = async () =>
  (await db.select().from(villages).where(eq(villages.groupId, groupId)))
    .sort((a, b) => a.travianVillageId - b.travianVillageId)
    .map(({ name, troops, troopsReadAt }) => ({ name, troops, troopsReadAt }))
const partial = async () =>
  (await db.select().from(villages).where(eq(villages.groupId, groupId)))
    .sort((a, b) => a.travianVillageId - b.travianVillageId)
    .map(({ troops, troopsPartial }) => ({ troops, partial: troopsPartial }))
const justNow = (at: Date | null) => at !== null && Date.now() - at.getTime() < 5000

beforeAll(async () => {
  for (const user of everyone) sessions[user.id] = await signIn(user)
  const [world] = await db.insert(gameworlds).values({ host, speed: 1 }).returning()
  const [group] = await db
    .insert(groups)
    .values({
      gameworldId: world!.id,
      name: 'Shield',
      discordGuildId: GUILD,
      defChannelId: 'c',
      scoutChannelId: 'c',
    })
    .returning()
  groupId = group!.id
  const [leaderUser] = await db.select().from(users).where(eq(users.discordUserId, leader.id))
  await db.insert(memberships).values({
    groupId,
    gameworldId: world!.id,
    userId: leaderUser!.id,
    role: 'member',
    givenRole: 'def_leader',
  })
  const onMap = { gameworldId: world!.id, population: 100 }
  await db.insert(mapVillages).values([
    { ...onMap, x: 1, y: 1, name: 'Hold', travianPlayerId: 4242, playerName: 'Aldric' },
    { ...onMap, x: 8, y: 8, name: 'Stonehold', travianPlayerId: 4343, playerName: 'Bera' },
  ])
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  for (const user of everyone) await db.delete(users).where(eq(users.discordUserId, user.id))
  await db.$client.end()
})

test('the troops a page gives are kept per village with the time, and a page that gives none changes nothing', async () => {
  await paste(player, aldric)
  expect(await stored()).toEqual([
    { name: 'Hold', troops: null, troopsReadAt: null },
    { name: 'Mill', troops: null, troopsReadAt: null },
  ])

  // The rally point of one village gives the troops of that village.
  await paste(player, aldric, [{ villageId: 10, units: { u1: 120, u4: 10, uhero: 1 } }])
  expect(await stored()).toEqual([
    { name: 'Hold', troops: { u1: 120, u4: 10, uhero: 1 }, troopsReadAt: expect.toSatisfy(justNow) },
    { name: 'Mill', troops: null, troopsReadAt: null },
  ])

  const longAgo = new Date('2026-01-01T00:00:00Z')
  await db.update(villages).set({ troopsReadAt: longAgo }).where(eq(villages.groupId, groupId))
  await paste(player, aldric)
  expect((await stored())[0]).toEqual({ name: 'Hold', troops: { u1: 120, u4: 10, uhero: 1 }, troopsReadAt: longAgo })

  // The village statistics give those of every village, a sitter's paste as well.
  await paste(sitter, aldric, [
    { villageId: 10, units: { u1: 90 } },
    { villageId: 11, units: {} },
  ])
  expect(await stored()).toEqual([
    { name: 'Hold', troops: { u1: 90 }, troopsReadAt: expect.toSatisfy(justNow) },
    { name: 'Mill', troops: {}, troopsReadAt: expect.toSatisfy(justNow) },
  ])
})

test('troops from a page that left some out are kept where there are none, and otherwise only when the player says so', async () => {
  await db
    .update(villages)
    .set({ troops: null, troopsReadAt: null })
    .where(eq(villages.groupId, groupId))
  const confirm = async (user: { id: string }, villageId: unknown, units: unknown) =>
    (await request(user, 'POST', '/ingest/troops', { villageId, units })).status

  // A rally point that cut its list short: better than nothing, and marked.
  const first = await paste(player, aldric, [{ villageId: 10, units: { u1: 50 }, partial: true }])
  expect(await first.json()).not.toHaveProperty('troopsToConfirm')
  expect(await partial()).toEqual([
    { troops: { u1: 50 }, partial: true },
    { troops: null, partial: false },
  ])

  // The next such page changes nothing, and comes back beside what is kept.
  const second = await paste(player, aldric, [{ villageId: 10, units: { u1: 60, u4: 2 }, partial: true }])
  const [asked] = (await second.json()).troopsToConfirm
  expect(asked).toEqual({
    villageId: expect.any(Number),
    name: 'Hold',
    x: 1,
    y: 1,
    kept: { units: { u1: 50 }, upkeep: 50, readAt: expect.any(String), partial: true },
    given: { units: { u1: 60, u4: 2 }, upkeep: 64 },
  })
  expect((await partial())[0]).toEqual({ troops: { u1: 50 }, partial: true })

  // Only somebody who plays the account says that it replaces them.
  expect(await confirm(other, asked.villageId, { u1: 60, u4: 2 })).toBe(403)
  expect(await confirm(outsider, asked.villageId, { u1: 60, u4: 2 })).toBe(403)
  expect(await confirm(player, asked.villageId, { u31: 5 })).toBe(400)
  expect(await confirm(player, 'Hold', { u1: 60 })).toBe(400)
  expect((await partial())[0]).toEqual({ troops: { u1: 50 }, partial: true })
  expect(await confirm(sitter, asked.villageId, { u1: 60, u4: 2 })).toBe(204)
  expect((await partial())[0]).toEqual({ troops: { u1: 60, u4: 2 }, partial: true })
  expect((await stored())[0]!.troopsReadAt).toSatisfy(justNow)

  // The village statistics give them all, and replace without asking.
  const whole = await paste(player, aldric, [
    { villageId: 10, units: { u1: 90 } },
    { villageId: 11, units: {} },
  ])
  expect(await whole.json()).not.toHaveProperty('troopsToConfirm')
  expect(await partial()).toEqual([
    { troops: { u1: 90 }, partial: false },
    { troops: {}, partial: false },
  ])

  // A page that left some out is then asked about as well.
  const third = await paste(player, aldric, [{ villageId: 10, units: { u1: 60 }, partial: true }])
  expect((await third.json()).troopsToConfirm).toMatchObject([
    { name: 'Hold', kept: { units: { u1: 90 }, partial: false }, given: { units: { u1: 60 } } },
  ])
  expect((await partial())[0]).toEqual({ troops: { u1: 90 }, partial: false })
})

test('troops that cannot be right are refused by the name of their parser', async () => {
  const before = await stored()
  for (const malformed of [
    // A page gives the troops of the account's own villages.
    [{ villageId: 20, units: { u1: 1 } }],
    [{ villageId: 10, units: { u1: 1 } }, { villageId: 10, units: { u1: 2 } }],
    [{ villageId: 10, units: { u31: 5 } }],
    [{ villageId: 10, units: { u1: 0 } }],
    [{ villageId: 10, units: { u1: 1.5 } }],
    [{ villageId: 10, units: { u1: '7' } }],
    [{ villageId: 10, units: [] }],
    [{ villageId: 10, units: { u1: 1 }, partial: 'yes' }],
    [{ villageId: 10 }],
    [null],
    'many',
  ]) {
    const res = await paste(player, aldric, malformed)
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ parser: 'villageTroops' })
  }
  expect(await stored()).toEqual(before)
})

test('a member sees the troops of the accounts they play, and def leaders see those of every account', async () => {
  await paste(other, bera, [{ villageId: 20, units: { u21: 300, u22: 40 }, partial: true }])

  const read = { readAt: expect.any(String), partial: false }
  const hold = { name: 'Hold', x: 1, y: 1, troops: { units: { u1: 90 }, upkeep: 90, ...read } }
  const mill = { name: 'Mill', x: 2, y: -3, troops: { units: {}, upkeep: 0, ...read } }
  const stonehold = {
    name: 'Stonehold',
    x: 8,
    y: 8,
    troops: { units: { u21: 300, u22: 40 }, upkeep: 340, ...read, partial: true },
  }
  expect(await troopsOf(player)).toEqual([{ account: 'Aldric', mine: true, villages: [hold, mill] }])
  expect(await troopsOf(sitter)).toEqual([{ account: 'Aldric', mine: true, villages: [hold, mill] }])
  expect(await troopsOf(other)).toEqual([{ account: 'Bera', mine: true, villages: [stonehold] }])
  expect(await troopsOf(leader)).toEqual([
    { account: 'Aldric', mine: false, villages: [hold, mill] },
    { account: 'Bera', mine: false, villages: [stonehold] },
  ])

  // A village whose troops no page has given yet is listed without any.
  await paste(other, { ...bera, villages: [...bera.villages, { id: 21, name: 'New', x: 9, y: 9, underAttack: false }] })
  expect((await troopsOf(other))[0]!.villages).toEqual([{ name: 'New', x: 9, y: 9, troops: null }, stonehold])

  expect((await request(outsider, 'GET', `/groups/${groupId}/troops`)).status).toBe(403)
})

test('def leaders see how the force of the group changes from day to day, and members do not', async () => {
  const today = new Date().toISOString().slice(0, 10)
  const force = async () =>
    ((await (await request(leader, 'GET', `/groups/${groupId}/force`)).json()) as GroupForce).days

  // What the pastes above left kept: 90 Legionnaires in Hold, nothing in Mill, and
  // 300 Phalanxes and 40 Swordsmen in Stonehold.
  expect(await force()).toEqual([
    { day: today, attack: 3600 + 4500 + 2600, defenseInfantry: 3150 + 12000 + 1400, defenseCavalry: 4500 + 15000 + 800, villages: 3 },
  ])

  // A page later the same day replaces what the day holds.
  await paste(player, aldric, [
    { villageId: 10, units: { u1: 100 } },
    { villageId: 11, units: {} },
  ])
  expect((await force())[0]).toMatchObject({ attack: 4000 + 4500 + 2600, villages: 3 })

  // Two days ago Hold had fewer, and nothing else was kept yet.
  const hold = (await db.select().from(villages).where(eq(villages.groupId, groupId))).find(
    (village) => village.name === 'Hold',
  )
  const before = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  await db
    .insert(villageTroopDays)
    .values({ groupId, villageId: hold!.id, day: before, troops: { u1: 10 }, partial: false })
  expect((await force()).map(({ day, attack, villages }) => [day, attack, villages])).toEqual([
    [before, 400, 1],
    [expect.any(String), 400, 1],
    [today, 4000 + 4500 + 2600, 3],
  ])

  expect((await request(player, 'GET', `/groups/${groupId}/force`)).status).toBe(403)
  expect((await request(outsider, 'GET', `/groups/${groupId}/force`)).status).toBe(403)
})
