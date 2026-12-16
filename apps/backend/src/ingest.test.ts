import type { Capture, DefCall } from '@testudo/protocol'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import {
  accounts,
  accountUsers,
  defCalls,
  gameworlds,
  groups,
  mapVillages,
  memberships,
  parserFailures,
  reinforcements,
  users,
  villages,
} from './db/schema.ts'
import { signIn } from './test/sign-in.ts'

const discord = vi.hoisted(() => ({ guildId: '', inGuild: true, lookups: 0, edits: 0 }))
vi.mock('./discord.ts', () => ({
  guildMember: async (guildId: string) => {
    if (guildId !== discord.guildId) return null
    discord.lookups += 1
    return discord.inGuild ? { canManage: false } : null
  },
  editCallMessage: async () => {
    discord.edits += 1
  },
  sendCallMessage: async () => 'posted',
}))

const run = crypto.randomUUID().slice(0, 8)
const host = `t${run}.x1.europe.travian.com`
const member = { id: `member-${run}`, username: 'member' }
const sitter = { id: `sitter-${run}`, username: 'sitter' }
const sessions: Record<string, string> = {}
let groupId: number

// A village as a page gives it. The mark of an attack is left out where the test is
// not about it, as a web UI from before it was read leaves it out.
type Listed = { id: number; name: string; x: number; y: number; underAttack?: boolean }
const capture = (villageList: Listed[], name = 'Aldric') => ({
  gameworld: host,
  ownPlayer: { name, villages: villageList },
})
const send = (user: { id: string }, body: unknown) =>
  app.request('/api/ingest', {
    method: 'POST',
    headers: { cookie: sessions[user.id]!, 'content-type': 'application/json' },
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
    .values({ gameworldId: world!.id, name: 'Shield', discordGuildId: discord.guildId, defChannelId: 'c', scoutChannelId: 'c' })
    .returning()
  groupId = group!.id
  for (const user of [member, sitter]) sessions[user.id] = await signIn(user)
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

test('refuses a request from nobody signed in, and a malformed capture', async () => {
  const anonymous = await app.request('/api/ingest', { method: 'POST', body: '{}' })
  expect(anonymous.status).toBe(401)
  expect((await send(member, { gameworld: 'example.com', ownPlayer: {} })).status).toBe(400)
  expect((await send(member, capture([{ id: 1, name: 'Hold', x: 1.5, y: 1 }]))).status).toBe(400)
})

test('a parser failure is stored once and counted from then on', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const failure = { gameworld: host, parser: 'ownPlayer', page: '/dorf1.php', error: 'TypeError', version: '0.0.1' }
  const report = (body: unknown, cookie = sessions[member.id]!) =>
    app.request('/api/ingest/failures', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  expect((await report(failure)).status).toBe(204)
  expect((await report({ ...failure, extra: 'is dropped' }, sessions[sitter.id])).status).toBe(204)
  expect((await report({ ...failure, version: '0.0.2' })).status).toBe(204)

  const stored = await db.select().from(parserFailures).where(eq(parserFailures.gameworld, host))
  expect(
    stored
      .map(({ parser, page, error, version, count }) => ({ parser, page, error, version, count }))
      .sort((a, b) => a.version.localeCompare(b.version)),
  ).toEqual([
    { parser: 'ownPlayer', page: '/dorf1.php', error: 'TypeError', version: '0.0.1', count: 2 },
    { parser: 'ownPlayer', page: '/dorf1.php', error: 'TypeError', version: '0.0.2', count: 1 },
  ])
  expect(stored.every((row) => row.lastSeenAt >= row.firstSeenAt)).toBe(true)
  // The server log gets a line the first time, not on every page every member sends.
  expect(logged).toHaveBeenCalledTimes(2)
  logged.mockRestore()

  await db.delete(parserFailures).where(eq(parserFailures.gameworld, host))
})

test('a parser failure report needs somebody signed in and can say only where the parser failed', async () => {
  const failure = { gameworld: host, parser: 'ownPlayer', page: '/dorf1.php', error: 'TypeError', version: '0.0.1' }
  const report = (body: unknown, cookie = sessions[member.id]!) =>
    app.request('/api/ingest/failures', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  expect((await report(failure, 'session=not-one')).status).toBe(401)
  for (const malformed of [
    { ...failure, gameworld: 'example.com' },
    { ...failure, page: 'dorf1.php' },
    { ...failure, page: '/build buildRallyPoint?newdid=12345' },
    { ...failure, error: 'Unexpected token "Aldric" in JSON' },
    { ...failure, version: 'x'.repeat(21) },
    { ...failure, parser: undefined },
    null,
  ]) {
    expect((await report(malformed)).status).toBe(400)
  }
  expect(await db.select().from(parserFailures).where(eq(parserFailures.gameworld, host))).toEqual([])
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
  await send(sitter, capture([{ id: 10, name: 'Hold', x: 1, y: 1 }]))
  expect(await db.select().from(accounts).where(eq(accounts.groupId, groupId))).toHaveLength(1)
  expect(await db.select().from(accountUsers).where(eq(accountUsers.groupId, groupId))).toHaveLength(2)
  expect(await storedVillages()).toEqual([{ id: 10, name: 'Hold', x: 1, y: 1 }])
})

test('whether a village is under attack is stored with the time it was read', async () => {
  const hold = async () => {
    const [village] = await db.select().from(villages).where(eq(villages.groupId, groupId))
    return { underAttack: village!.underAttack, readAt: village!.attacksReadAt }
  }
  const justNow = (at: Date | null) => at !== null && Date.now() - at.getTime() < 5000

  await send(member, capture([{ id: 10, name: 'Hold', x: 1, y: 1, underAttack: true }]))
  expect(await hold()).toEqual({ underAttack: true, readAt: expect.toSatisfy(justNow) })

  // A page that does not say changes nothing.
  const longAgo = new Date('2026-01-01T00:00:00Z')
  await db.update(villages).set({ attacksReadAt: longAgo }).where(eq(villages.groupId, groupId))
  await send(member, capture([{ id: 10, name: 'Hold', x: 1, y: 1 }]))
  expect(await hold()).toEqual({ underAttack: true, readAt: longAgo })

  for (const malformed of [1, 'true', null]) {
    const res = await send(member, capture([{ id: 10, name: 'Hold', x: 1, y: 1, underAttack: malformed as unknown as boolean }]))
    expect(res.status).toBe(400)
  }
  expect(await hold()).toEqual({ underAttack: true, readAt: longAgo })

  await send(member, capture([{ id: 10, name: 'Hold', x: 1, y: 1, underAttack: false }]))
  expect(await hold()).toEqual({ underAttack: false, readAt: expect.toSatisfy(justNow) })
})

// What the rally point says about troops that arrive at the given second: a
// countdown, and the minutes and seconds of the arrival's time of day.
const hold = [{ id: 10, name: 'Hold', x: 1, y: 1 }]
const arrives = (at: number) => ({
  arrivesIn: at - Math.floor(Date.now() / 1000),
  arrivesPastHour: at % 3600,
})
const sent = (to: { x: number; y: number }, at: number, units: Record<string, number>) => ({
  origin: { x: 1, y: 1 },
  destination: to,
  ...arrives(at),
  units,
})
const sentTo = async (to: { x: number; y: number }) =>
  (await db.select().from(reinforcements).where(eq(reinforcements.groupId, groupId)))
    .filter((row) => row.destinationX === to.x && row.destinationY === to.y)
    .sort((a, b) => a.arrivalAt!.getTime() - b.arrivalAt!.getTime() || a.wave - b.wave)
const soon = () => Math.floor(Date.now() / 1000) + 1800

test('troops seen leaving for a village that has a call count toward it, and only once', async () => {
  const target = { x: 5, y: 5 }
  const [call] = await db
    .insert(defCalls)
    .values({
      groupId,
      targetX: 5,
      targetY: 5,
      landingAt: new Date(Date.now() + 3600 * 1000),
      upkeepNeeded: 1000,
      status: 'open',
      discordChannelId: 'c',
      discordMessageId: 'm',
    })
    .returning()
  const [account] = await db.select().from(accounts).where(eq(accounts.groupId, groupId))
  const [reader] = await db.select().from(users).where(eq(users.discordUserId, member.id))
  const at = soon()
  const troops = { u1: 100, u4: 10, uhero: 1 }
  discord.edits = 0

  const res = await send(member, { ...capture(hold), reinforcements: [sent(target, at, troops)] })
  expect(await res.json()).toEqual({ synced: true, group: 'Shield', account: 'Aldric' })
  expect(await sentTo(target)).toMatchObject([
    {
      defCallId: call!.id,
      userId: reader!.id,
      accountId: account!.id,
      originX: 1,
      originY: 1,
      arrivalAt: new Date(at * 1000),
      units: troops,
      upkeep: 100 + 20 + 6,
      verified: true,
      wave: 0,
    },
  ])
  expect(discord.edits).toBe(1)

  // The next views of the rally point, by the member and by a sitter, show the
  // same troops with less time to go.
  const later = { ...sent(target, at, troops), arrivesIn: at - Math.floor(Date.now() / 1000) - 40 }
  await send(member, { ...capture(hold), reinforcements: [later] })
  await send(sitter, { ...capture(hold), reinforcements: [later] })
  expect(await sentTo(target)).toMatchObject([{ userId: reader!.id, upkeep: 126 }])
  expect(discord.edits).toBe(1)

  const { call: shown } = (await (
    await app.request(`/api/calls/${call!.id}`, { headers: { cookie: sessions[member.id]! } })
  ).json()) as { call: DefCall }
  expect(shown.upkeepSent).toEqual({ verified: 126, unverified: 0 })
  expect(shown.reinforcements).toMatchObject([{ sender: 'member', upkeep: 126, verified: true }])
})

test('troops landing on the same second are told apart, and those too late for the call are left out of it', async () => {
  const target = { x: 5, y: 5 }
  const [call] = await db.select().from(defCalls).where(eq(defCalls.groupId, groupId))
  const [first] = await sentTo(target)
  const at = first!.arrivalAt!.getTime() / 1000
  const same = sent(target, at, { u1: 100, u4: 10, uhero: 1 })
  const second = sent(target, at, { u2: 50 })
  const late = sent(target, at + 7200, { u3: 9 })
  discord.edits = 0

  await send(member, { ...capture(hold), reinforcements: [same, second, late] })
  expect(await sentTo(target)).toMatchObject([
    { wave: 0, upkeep: 126, defCallId: call!.id },
    { wave: 1, upkeep: 50, defCallId: call!.id },
    { wave: 0, upkeep: 9, defCallId: null },
  ])
  expect(discord.edits).toBe(1)

  // The page can list the two in the other order. What is stored follows the page,
  // so that neither is counted twice and neither is lost.
  await send(member, { ...capture(hold), reinforcements: [second, same, late] })
  expect(await sentTo(target)).toMatchObject([
    { wave: 0, upkeep: 50 },
    { wave: 1, upkeep: 126 },
    { wave: 0, upkeep: 9 },
  ])
})

test('a call made later takes the troops already on their way to the village', async () => {
  const target = { x: 7, y: 7 }
  const at = soon()
  await send(member, {
    ...capture(hold),
    reinforcements: [sent(target, at, { u21: 30 }), sent(target, at + 7200, { u21: 1 })],
  })
  expect(await sentTo(target)).toMatchObject([{ defCallId: null }, { defCallId: null }])

  const made = await app.request('/api/calls', {
    method: 'POST',
    headers: { cookie: sessions[member.id]!, 'content-type': 'application/json' },
    body: JSON.stringify({ groupId, x: 7, y: 7, landsInSeconds: 3600, upkeepNeeded: 500 }),
  })
  const call = (await made.json()) as DefCall
  expect(call.upkeepSent).toEqual({ verified: 30, unverified: 0 })
  expect((await sentTo(target)).map((row) => row.defCallId)).toEqual([call.id, null])
})

test('refuses reinforcements that cannot be right, and says which parser read them', async () => {
  const good = sent({ x: 9, y: 9 }, soon(), { u1: 1 })
  for (const malformed of [
    [{ ...good, origin: { x: 2, y: 2 } }],
    [{ ...good, destination: { x: 401, y: 0 } }],
    [{ ...good, destination: { x: 0 } }],
    [{ ...good, arrivesIn: -1 }],
    [{ ...good, arrivesIn: 1.5 }],
    [{ ...good, arrivesPastHour: 3600 }],
    [{ ...good, units: {} }],
    [{ ...good, units: null }],
    [{ ...good, units: { u31: 1 } }],
    [{ ...good, units: { u1: 0 } }],
    [{ ...good, units: { u1: '5' } }],
    [good, null],
    Array(201).fill(good),
    'none',
  ]) {
    const res = await send(member, { ...capture(hold), reinforcements: malformed })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'malformed capture', parser: 'outgoingReinforcements' })
  }
  expect(await sentTo({ x: 9, y: 9 })).toEqual([])

  const res = await send(member, { ...capture([{ id: 10, name: 'Hold', x: 1.5, y: 1 }]), reinforcements: [good] })
  expect(await res.json()).toEqual({ error: 'malformed capture', parser: 'ownPlayer' })
})

test('an account that is not on the map yet is not stored', async () => {
  const res = await send(member, capture([{ id: 50, name: 'Fresh', x: 9, y: 9 }], 'Newcomer'))
  expect(await res.json()).toEqual({ synced: false, reason: 'account_not_on_map' })
  expect(await db.select().from(accounts).where(eq(accounts.groupId, groupId))).toHaveLength(1)
})

test('a page from another gameworld, where a player has the same name, is not stored', async () => {
  const before = await storedVillages()
  const res = await send(member, capture([{ id: 70, name: 'Elsewhere', x: 40, y: 40 }]))
  expect(await res.json()).toEqual({ synced: false, reason: 'account_not_on_map' })
  expect(await storedVillages()).toEqual(before)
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
