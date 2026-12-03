import type { Capture } from '@testudo/protocol'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import {
  accounts,
  accountUsers,
  gameworlds,
  groups,
  mapVillages,
  memberships,
  users,
  villages,
} from './db/schema.ts'
import { signIn } from './test/sign-in.ts'

const discord = vi.hoisted(() => ({ guildId: '', inGuild: true, lookups: 0 }))
vi.mock('./discord.ts', () => ({
  guildMember: async (guildId: string) => {
    if (guildId !== discord.guildId) return null
    discord.lookups += 1
    return discord.inGuild ? { roleIds: [], canManage: false } : null
  },
}))

const run = crypto.randomUUID().slice(0, 8)
const host = `t${run}.x1.europe.travian.com`
const member = { id: `member-${run}`, username: 'member' }
const sitter = { id: `sitter-${run}`, username: 'sitter' }
const tokens: Record<string, string> = {}
let groupId: number

const capture = (villageList: Capture['ownPlayer']['villages'], name = 'Aldric'): Capture => ({
  gameworld: host,
  ownPlayer: { name, tribeId: 1, isSitter: false, activeVillageId: villageList[0]!.id, villages: villageList },
})
const send = (user: { id: string }, body: unknown) =>
  app.request('/api/ingest', {
    method: 'POST',
    headers: { authorization: `Bearer ${tokens[user.id]}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const storedVillages = async () =>
  (await db.select().from(villages).where(eq(villages.groupId, groupId)))
    .map(({ travianVillageId, name, x, y }) => ({ id: travianVillageId, name, x, y }))
    .sort((a, b) => a.id - b.id)

beforeAll(async () => {
  discord.guildId = `guild-${run}`
  const [world] = await db.insert(gameworlds).values({ host, speed: 1 }).returning()
  const [group] = await db
    .insert(groups)
    .values({ gameworldId: world!.id, name: 'Shield', discordGuildId: discord.guildId, defChannelId: 'c' })
    .returning()
  groupId = group!.id
  for (const user of [member, sitter]) {
    const session = await signIn(user)
    const pair = await app.request('/api/extension/pair', { method: 'POST', headers: { cookie: session } })
    tokens[user.id] = ((await pair.json()) as { token: string }).token
  }
  await db.insert(mapVillages).values({
    gameworldId: world!.id,
    x: 1,
    y: 1,
    name: 'Hold',
    travianPlayerId: 4242,
    playerName: 'Aldric',
    population: 100,
  })
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  for (const user of [member, sitter]) await db.delete(users).where(eq(users.discordUserId, user.id))
  await db.$client.end()
})

test('refuses a request without a paired extension, and a malformed capture', async () => {
  const anonymous = await app.request('/api/ingest', { method: 'POST', body: '{}' })
  expect(anonymous.status).toBe(401)
  expect((await send(member, { gameworld: 'example.com', ownPlayer: {} })).status).toBe(400)
  expect((await send(member, capture([{ id: 1, name: 'Hold', x: 1.5, y: 1 }]))).status).toBe(400)
})

test('stores the account and its villages in the group on that gameworld', async () => {
  const res = await send(member, capture([{ id: 10, name: 'Hold', x: 1, y: 1 }, { id: 11, name: 'Mill', x: 2, y: -3 }]))
  expect(await res.json()).toEqual({ synced: true, group: 'Shield', account: 'Aldric' })

  const [account] = await db.select().from(accounts).where(eq(accounts.groupId, groupId))
  expect(account).toMatchObject({ name: 'Aldric', travianPlayerId: 4242 })
  expect(Date.now() - account!.villagesCapturedAt!.getTime()).toBeLessThan(5000)
  expect(await storedVillages()).toEqual([
    { id: 10, name: 'Hold', x: 1, y: 1 },
    { id: 11, name: 'Mill', x: 2, y: -3 },
  ])
})

test('the same capture again changes nothing but the time the account was last read', async () => {
  const longAgo = new Date('2026-01-01T00:00:00Z')
  await db.update(accounts).set({ villagesCapturedAt: longAgo }).where(eq(accounts.groupId, groupId))
  await send(member, capture([{ id: 10, name: 'Hold', x: 1, y: 1 }, { id: 11, name: 'Mill', x: 2, y: -3 }]))
  const [account] = await db.select().from(accounts).where(eq(accounts.groupId, groupId))
  expect(account!.villagesCapturedAt!.getTime()).toBeGreaterThan(longAgo.getTime())
})

test('the same capture again changes nothing, and a new one replaces the village list', async () => {
  const same = capture([{ id: 10, name: 'Hold', x: 1, y: 1 }, { id: 11, name: 'Mill', x: 2, y: -3 }])
  await send(member, same)
  await send(member, same)
  expect(await db.select().from(accounts).where(eq(accounts.groupId, groupId))).toHaveLength(1)
  expect(await storedVillages()).toHaveLength(2)

  await send(member, capture([{ id: 10, name: 'Hold renamed', x: 1, y: 1 }, { id: 12, name: 'New', x: 5, y: 5 }]))
  expect(await storedVillages()).toEqual([
    { id: 10, name: 'Hold renamed', x: 1, y: 1 },
    { id: 12, name: 'New', x: 5, y: 5 },
  ])
})

test('a sitter updates the account shown on the page, and is linked to it', async () => {
  await send(sitter, { ...capture([{ id: 10, name: 'Hold', x: 1, y: 1 }]), ownPlayer: { ...capture([{ id: 10, name: 'Hold', x: 1, y: 1 }]).ownPlayer, isSitter: true } })
  expect(await db.select().from(accounts).where(eq(accounts.groupId, groupId))).toHaveLength(1)
  expect(await db.select().from(accountUsers).where(eq(accountUsers.groupId, groupId))).toHaveLength(2)
  expect(await storedVillages()).toEqual([{ id: 10, name: 'Hold', x: 1, y: 1 }])
})

test('an account that is not on the map yet is not stored', async () => {
  const res = await send(member, capture([{ id: 50, name: 'Fresh', x: 9, y: 9 }], 'Newcomer'))
  expect(await res.json()).toEqual({ synced: false, reason: 'account_not_on_map' })
  expect(await db.select().from(accounts).where(eq(accounts.groupId, groupId))).toHaveLength(1)
})

test('asks Discord about a member at most once per ten minutes', async () => {
  const before = discord.lookups
  await send(member, capture([{ id: 10, name: 'Hold', x: 1, y: 1 }]))
  await send(member, capture([{ id: 10, name: 'Hold', x: 1, y: 1 }]))
  expect(discord.lookups).toBe(before)
})

test('a member who left the Discord server stops syncing once memberships are refreshed', async () => {
  discord.inGuild = false
  const [user] = await db.select().from(users).where(eq(users.discordUserId, member.id))
  await db
    .update(users)
    .set({ membershipsSyncedAt: new Date(Date.now() - 11 * 60 * 1000) })
    .where(eq(users.id, user!.id))

  const res = await send(member, capture([{ id: 10, name: 'Hold', x: 1, y: 1 }]))
  expect(await res.json()).toEqual({ synced: false, reason: 'no_group' })
  expect(await db.select().from(memberships).where(eq(memberships.userId, user!.id))).toEqual([])
})
