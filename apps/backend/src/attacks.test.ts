import type { DefCall, IngestResult } from '@testudo/protocol'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { closeLandedCalls } from './calls.ts'
import { db } from './db/client.ts'
import {
  defCalls,
  gameworlds,
  groups,
  incomingAttacks,
  mapVillages,
  memberships,
  reinforcements,
  users,
  villages,
} from './db/schema.ts'
import { signIn } from './test/sign-in.ts'

const run = crypto.randomUUID().slice(0, 8)
const GUILD = `guild-${run}`

const discord = vi.hoisted(() => ({
  sendCallMessage: vi.fn(),
  editCallMessage: vi.fn(),
}))
vi.mock('./discord.ts', () => ({
  ...discord,
  guildMember: async (guildId: string) => (guildId === GUILD ? { canManage: false } : null),
}))

const host = `t${run}.x1.europe.travian.com`
const attacked = { id: `attacked-${run}`, username: 'attacked' }
const sitter = { id: `sitter-${run}`, username: 'sitter' }
const leader = { id: `leader-${run}`, username: 'leader' }
const member = { id: `member-${run}`, username: 'member' }
const everyone = [attacked, sitter, leader, member]
const sessions: Record<string, string> = {}
let groupId: number

const hold = { x: 1, y: 1 }
const raven = { x: -55, y: 60 }
const unknown = { x: 80, y: 80 }
const page = {
  gameworld: host,
  ownPlayer: {
    name: 'Aldric',
    villages: [
      { id: 10, name: 'Hold', ...hold, underAttack: true },
      { id: 11, name: 'Mill', x: 2, y: -3, underAttack: false },
    ],
  },
}
// What the rally point says about an attack that lands at the given second: a
// countdown, and the minutes and seconds of the landing's time of day.
const attack = (from: { x: number; y: number }, at: number, on = hold) => ({
  origin: from,
  target: on,
  arrivesIn: at - Math.floor(Date.now() / 1000),
  arrivesPastHour: at % 3600,
})
const inSeconds = (seconds: number) => Math.floor(Date.now() / 1000) + seconds

const request = (user: { id: string }, method: string, path: string, body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { cookie: sessions[user.id]!, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const paste = async (user: { id: string }, attacks: unknown[]) =>
  (await (await request(user, 'POST', '/ingest', { ...page, attacks })).json()) as Extract<
    IngestResult,
    { synced: true }
  >
const view = async (user: { id: string }, callId: number) =>
  (await (await request(user, 'GET', `/calls/${callId}`)).json()) as { call: DefCall; canCancel: boolean }
const inProgress = async () =>
  ((await (await request(member, 'GET', `/calls?group=${groupId}`)).json()) as { calls: DefCall[] }).calls
const open = (user: { id: string }, callId: number, body: unknown = { upkeepNeeded: 4000 }) =>
  request(user, 'POST', `/calls/${callId}/open`, body)

beforeAll(async () => {
  for (const user of everyone) sessions[user.id] = await signIn(user)
  const [world] = await db.insert(gameworlds).values({ host, speed: 1 }).returning()
  const [group] = await db
    .insert(groups)
    .values({ gameworldId: world!.id, name: 'Shield', discordGuildId: GUILD, defChannelId: 'c', scoutChannelId: 'c' })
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
    { ...onMap, ...hold, name: 'Hold', travianPlayerId: 4242, playerName: 'Aldric' },
    { ...onMap, ...raven, name: 'Raven', travianPlayerId: 77, playerName: 'Brak' },
  ])
  // The player and their sitter are known to play the account from here on.
  await paste(attacked, [])
  await paste(sitter, [])
})

beforeEach(async () => {
  discord.sendCallMessage.mockReset().mockResolvedValue('message-1')
  discord.editCallMessage.mockReset()
  await db.delete(incomingAttacks).where(eq(incomingAttacks.groupId, groupId))
  await db.delete(reinforcements).where(eq(reinforcements.groupId, groupId))
  await db.delete(defCalls).where(eq(defCalls.groupId, groupId))
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  for (const user of everyone) await db.delete(users).where(eq(users.discordUserId, user.id))
  await db.$client.end()
})

test('the attacks on a pasted rally point make one draft for the village, and nobody is told', async () => {
  const first = inSeconds(900)
  const later = inSeconds(1800)
  const result = await paste(attacked, [
    attack(unknown, first),
    attack(raven, later),
    attack(raven, later),
  ])
  expect(result).toMatchObject({ synced: true, drafts: [expect.any(Number)] })

  const calls = await inProgress()
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({
    id: result.drafts![0],
    status: 'draft',
    ...hold,
    village: { name: 'Hold', player: 'Aldric' },
    landingAt: new Date(first * 1000).toISOString(),
    upkeepNeeded: null,
    note: null,
    createdBy: null,
    attacks: [
      { ...unknown, village: null, landingAt: new Date(first * 1000).toISOString() },
      { ...raven, village: { name: 'Raven', player: 'Brak' }, landingAt: new Date(later * 1000).toISOString() },
      { ...raven, village: { name: 'Raven', player: 'Brak' }, landingAt: new Date(later * 1000).toISOString() },
    ],
  })
  expect(discord.sendCallMessage).not.toHaveBeenCalled()
  expect(discord.editCallMessage).not.toHaveBeenCalled()
})

test('the same attacks pasted again make no second draft, and a new attack joins the one there is', async () => {
  const at = inSeconds(1800)
  const { drafts } = await paste(attacked, [attack(raven, at)])

  // The next views of the rally point, by the player and by a sitter, show the same
  // attack with less time to go.
  const again = { ...attack(raven, at), arrivesIn: at - Math.floor(Date.now() / 1000) - 40 }
  expect((await paste(attacked, [again])).drafts).toEqual(drafts)
  expect((await paste(sitter, [again])).drafts).toEqual(drafts)
  expect(await inProgress()).toMatchObject([{ id: drafts![0], attacks: [{ ...raven }] }])

  // Faster troops, sent later, land first.
  const sooner = inSeconds(600)
  expect((await paste(attacked, [attack(unknown, sooner), again])).drafts).toEqual(drafts)
  expect(await inProgress()).toMatchObject([
    {
      id: drafts![0],
      landingAt: new Date(sooner * 1000).toISOString(),
      attacks: [{ ...unknown }, { ...raven }],
    },
  ])
})

test('a village keeps when its attacks were last read, apart from when its mark was', async () => {
  const read = async () => {
    const [village] = (await db.select().from(villages).where(eq(villages.groupId, groupId))).filter(
      (row) => row.x === hold.x && row.y === hold.y,
    )
    return { mark: village!.attacksReadAt!, list: village!.attackListReadAt }
  }
  await db.update(villages).set({ attackListReadAt: null }).where(eq(villages.groupId, groupId))

  await paste(attacked, [attack(raven, inSeconds(1800))])
  const first = await read()
  expect(first.list).toEqual(first.mark)

  // Any other page marks the village and lists none of its attacks.
  await paste(attacked, [])
  const second = await read()
  expect(second.list).toEqual(first.list)
  expect(second.mark.getTime()).toBeGreaterThan(first.mark.getTime())
})

test('attacks that cannot be right are refused by the name of their parser', async () => {
  const at = inSeconds(1800)
  for (const malformed of [
    // The rally point of a village lists the attacks on that village only.
    [attack(raven, at, { x: 9, y: 9 })],
    [{ ...attack(raven, at), origin: { x: 401, y: 0 } }],
    [{ ...attack(raven, at), origin: undefined }],
    [{ ...attack(raven, at), arrivesIn: -1 }],
    [{ ...attack(raven, at), arrivesPastHour: 3600 }],
    [null],
    'three',
    Array.from({ length: 501 }, () => attack(raven, at)),
  ]) {
    const res = await request(attacked, 'POST', '/ingest', { ...page, attacks: malformed })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ parser: 'incomingAttacks' })
  }
  expect(await inProgress()).toEqual([])
})

test('the attacked player, a sitter, a def leader open a draft by saying how much is needed, and no other member', async () => {
  const at = inSeconds(1800)
  // Troops that a rally point showed leaving for the village before anybody called.
  await request(attacked, 'POST', '/ingest', {
    ...page,
    reinforcements: [
      {
        origin: { x: 2, y: -3 },
        destination: hold,
        arrivesIn: at - 60 - Math.floor(Date.now() / 1000),
        arrivesPastHour: (at - 60) % 3600,
        units: { u1: 300 },
      },
    ],
  })
  const [callId] = (await paste(attacked, [attack(raven, at)])).drafts!

  expect((await view(attacked, callId!)).canCancel).toBe(true)
  expect((await view(sitter, callId!)).canCancel).toBe(true)
  expect((await view(leader, callId!)).canCancel).toBe(true)
  expect((await view(member, callId!)).canCancel).toBe(false)

  expect((await open(member, callId!)).status).toBe(403)
  for (const malformed of [{}, { upkeepNeeded: 0 }, { upkeepNeeded: 1.5 }, { upkeepNeeded: 500, note: 'x'.repeat(501) }]) {
    expect((await open(attacked, callId!, malformed)).status).toBe(400)
  }
  expect((await view(member, callId!)).call.status).toBe('draft')
  expect(discord.sendCallMessage).not.toHaveBeenCalled()

  expect((await open(sitter, callId!, { upkeepNeeded: 4000, note: '  rams  ' })).status).toBe(204)
  expect((await view(member, callId!)).call).toMatchObject({
    status: 'open',
    upkeepNeeded: 4000,
    note: 'rams',
    createdBy: 'sitter',
    landingAt: new Date(at * 1000).toISOString(),
    upkeepSent: { verified: 300, unverified: 0 },
    attacks: [{ ...raven }],
  })
  expect(discord.sendCallMessage).toHaveBeenCalledTimes(1)

  expect((await open(leader, callId!)).status).toBe(409)
  expect(discord.sendCallMessage).toHaveBeenCalledTimes(1)
})

test('an open call takes the new attacks on its village and keeps the time it was posted with', async () => {
  const at = inSeconds(1800)
  const [callId] = (await paste(attacked, [attack(raven, at)])).drafts!
  await open(leader, callId!)

  const sooner = inSeconds(600)
  expect((await paste(attacked, [attack(unknown, sooner), attack(raven, at)])).drafts).toBeUndefined()
  expect(await inProgress()).toMatchObject([
    {
      id: callId,
      status: 'open',
      landingAt: new Date(at * 1000).toISOString(),
      attacks: [{ ...unknown }, { ...raven }],
    },
  ])
})

test('nobody answers a draft or logs troops on it', async () => {
  const [callId] = (await paste(attacked, [attack(raven, inSeconds(1800))])).drafts!
  expect((await request(member, 'POST', `/calls/${callId}/sent`, { upkeep: 100 })).status).toBe(409)
  expect((await view(member, callId!)).call.upkeepSent).toEqual({ verified: 0, unverified: 0 })
})

test('a dismissed draft stays dismissed, and a new attack on the village makes a new one', async () => {
  const at = inSeconds(1800)
  const [dismissed] = (await paste(attacked, [attack(raven, at)])).drafts!
  expect((await request(member, 'POST', `/calls/${dismissed}/cancel`)).status).toBe(403)
  expect((await request(attacked, 'POST', `/calls/${dismissed}/cancel`)).status).toBe(204)
  expect(discord.editCallMessage).not.toHaveBeenCalled()

  expect((await paste(attacked, [attack(raven, at)])).drafts).toBeUndefined()
  expect(await inProgress()).toEqual([])

  const next = inSeconds(2400)
  const { drafts } = await paste(attacked, [attack(raven, at), attack(raven, next)])
  expect(drafts).toHaveLength(1)
  expect(drafts![0]).not.toBe(dismissed)
  expect(await inProgress()).toMatchObject([
    { id: drafts![0], status: 'draft', landingAt: new Date(next * 1000).toISOString(), attacks: [{ ...raven }] },
  ])
})

test('a draft closes when its first attack lands, and an attack still on its way gets a new one', async () => {
  const later = inSeconds(3600)
  const [callId] = (await paste(attacked, [attack(unknown, inSeconds(600)), attack(raven, later)])).drafts!
  expect(await closeLandedCalls()).toEqual([])

  await db.update(defCalls).set({ landingAt: new Date(Date.now() - 1000) }).where(eq(defCalls.id, callId!))
  expect(await closeLandedCalls()).toEqual([{ id: callId }])
  expect((await view(member, callId!)).call.status).toBe('landed')
  expect((await open(attacked, callId!)).status).toBe(409)
  expect(discord.sendCallMessage).not.toHaveBeenCalled()
  expect(discord.editCallMessage).not.toHaveBeenCalled()

  const { drafts } = await paste(attacked, [attack(raven, later)])
  expect(drafts).toHaveLength(1)
  expect(drafts![0]).not.toBe(callId)
  expect(await inProgress()).toMatchObject([
    { id: drafts![0], status: 'draft', landingAt: new Date(later * 1000).toISOString(), attacks: [{ ...raven }] },
  ])
})
