import type { DefCall } from '@testudo/protocol'
import { and, eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import type { CallMessage } from './call-message.ts'
import { closeLandedCalls } from './calls.ts'
import { db } from './db/client.ts'
import {
  accounts,
  accountUsers,
  defCalls,
  gameworlds,
  groups,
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

// A made-up Discord server: everyone but the outsider is in it.
vi.mock('./discord.ts', () => ({
  ...discord,
  guildMember: async (guildId: string, userId: string) =>
    guildId !== GUILD || userId.startsWith('outsider') ? null : { canManage: false },
}))

const host = `t${run}.x1.europe.travian.com`
const caller = { id: `caller-${run}`, username: 'caller' }
const sender = { id: `sender-${run}`, username: 'sender' }
const leader = { id: `leader-${run}`, username: 'leader' }
const attacked = { id: `attacked-${run}`, username: 'attacked' }
const outsider = { id: `outsider-${run}`, username: 'outsider' }
const everyone = [caller, sender, leader, attacked, outsider]
const sessions: Record<string, string> = {}
let groupId: number

const request = (user: { id: string }, method: string, path: string, body?: unknown) =>
  app.request(`/api/calls${path}`, {
    method,
    headers: { cookie: sessions[user.id]!, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const create = (user: { id: string }, call: Record<string, unknown> = {}) =>
  request(user, 'POST', '', { groupId, x: 10, y: -20, landsInSeconds: 3600, upkeepNeeded: 5000, ...call })
const created = async (user: { id: string }, call: Record<string, unknown> = {}) =>
  (await (await create(user, call)).json()) as DefCall
const view = async (user: { id: string }, callId: number) =>
  (await (await request(user, 'GET', `/${callId}`)).json()) as { call: DefCall; canCancel: boolean }
const openCalls = async (user: { id: string }) =>
  ((await (await request(user, 'GET', `?group=${groupId}`)).json()) as { calls: DefCall[] }).calls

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
  await db.insert(mapVillages).values({
    gameworldId: world!.id,
    x: 10,
    y: -20,
    name: 'Hold',
    travianPlayerId: 4242,
    playerName: 'Aldric',
    population: 100,
  })

  const [attackedUser] = await db.select().from(users).where(eq(users.discordUserId, attacked.id))
  const [account] = await db
    .insert(accounts)
    .values({ groupId, travianPlayerId: 4242, name: 'Aldric' })
    .returning()
  await db.insert(accountUsers).values({ groupId, accountId: account!.id, userId: attackedUser!.id })
  await db
    .insert(villages)
    .values({ groupId, accountId: account!.id, travianVillageId: 1, name: 'Hold', x: 10, y: -20 })
})

beforeEach(async () => {
  discord.sendCallMessage.mockReset().mockResolvedValue('message-1')
  discord.editCallMessage.mockReset()
  await db.delete(reinforcements).where(eq(reinforcements.groupId, groupId))
  await db.delete(defCalls).where(eq(defCalls.groupId, groupId))
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  for (const user of everyone) await db.delete(users).where(eq(users.discordUserId, user.id))
  await db.$client.end()
})

test('a member calls for defense, and the call is open at once with the village from the map', async () => {
  const before = Date.now()
  const res = await create(caller, { note: '  two rams  ' })
  expect(res.status).toBe(201)
  const call = (await res.json()) as DefCall

  expect(call).toMatchObject({
    status: 'open',
    x: 10,
    y: -20,
    village: { name: 'Hold', player: 'Aldric' },
    upkeepNeeded: 5000,
    upkeepSent: { verified: 0, unverified: 0 },
    note: 'two rams',
    createdBy: 'caller',
  })
  const landsIn = Date.parse(call.landingAt) - before
  expect(landsIn).toBeGreaterThanOrEqual(3600_000)
  expect(landsIn).toBeLessThan(3605_000)
  expect((await openCalls(sender)).map((open) => open.id)).toEqual([call.id])
})

const description = (message: CallMessage) => message.embeds[0]!.description

test('a new call is posted in the group\'s def channel, and every change edits that message', async () => {
  const call = await created(caller)
  expect(discord.sendCallMessage).toHaveBeenCalledExactlyOnceWith('c', expect.anything(), 'Hold (10|-20)', [])
  expect(description(discord.sendCallMessage.mock.calls[0]![1])).toContain('**0 of 5,000**')
  expect(discord.editCallMessage).not.toHaveBeenCalled()

  await request(sender, 'POST', `/${call.id}/sent`, { upkeep: 1200 })
  expect(discord.editCallMessage).toHaveBeenLastCalledWith('c', 'message-1', expect.anything())
  expect(description(discord.editCallMessage.mock.lastCall![2])).toContain('**1,200 of 5,000**')

  const [entry] = (await view(caller, call.id)).call.reinforcements
  await request(sender, 'DELETE', `/${call.id}/sent/${entry!.id}`)
  expect(description(discord.editCallMessage.mock.lastCall![2])).toContain('**0 of 5,000**')

  await request(caller, 'POST', `/${call.id}/cancel`)
  expect(discord.editCallMessage.mock.lastCall![2].embeds[0].title).toBe('Cancelled: Hold (10|-20)')
  expect(discord.sendCallMessage).toHaveBeenCalledOnce()
})

test('a new call pings the defenders with a village nearby, nearest first, and nobody who knows already', async () => {
  const everyoneBut = (...left: { id: string }[]) => everyone.filter((user) => !left.includes(user))
  const plays = async (user: { id: string }, playerId: number, ...spots: [number, number][]) => {
    const [row] = await db.select().from(users).where(eq(users.discordUserId, user.id))
    const [account] = await db
      .insert(accounts)
      .values({ groupId, travianPlayerId: playerId, name: user.id })
      .returning()
    await db.insert(accountUsers).values({ groupId, accountId: account!.id, userId: row!.id })
    await db.insert(villages).values(
      spots.map(([x, y], n) => ({
        groupId,
        accountId: account!.id,
        travianVillageId: playerId * 10 + n,
        name: 'v',
        x,
        y,
      })),
    )
    return account!.id
  }
  // The target is at (10|-20). The sender is 5 fields away, the leader 30, the caller 1.
  const added = [
    await plays(sender, 5001, [13, -24], [200, 200]),
    await plays(leader, 5002, [40, -20]),
    await plays(caller, 5003, [10, -21]),
  ]
  for (const user of everyoneBut(outsider)) await openCalls(user)
  const mark = (defender: boolean, ...marked: { id: string }[]) =>
    db
      .update(memberships)
      .set({ defender })
      .where(
        and(
          eq(memberships.groupId, groupId),
          inArray(
            memberships.userId,
            db
              .select({ id: users.id })
              .from(users)
              .where(inArray(users.discordUserId, marked.map((user) => user.id))),
          ),
        ),
      )
  const pinged = async (pingDistance: number) => {
    await db.update(groups).set({ pingDistance }).where(eq(groups.id, groupId))
    discord.sendCallMessage.mockClear()
    const call = await created(caller)
    await request(caller, 'POST', `/${call.id}/cancel`)
    return discord.sendCallMessage.mock.lastCall![3]
  }

  await mark(true, ...everyoneBut(outsider))
  expect(await pinged(10)).toEqual([sender.id])
  expect(await pinged(30)).toEqual([sender.id, leader.id])
  await mark(false, sender)
  expect(await pinged(30)).toEqual([leader.id])

  await mark(false, ...everyoneBut(outsider))
  await db.update(groups).set({ pingDistance: 30 }).where(eq(groups.id, groupId))
  await db.delete(villages).where(inArray(villages.accountId, added))
  await db.delete(accountUsers).where(inArray(accountUsers.accountId, added))
  await db.delete(accounts).where(inArray(accounts.id, added))
})

test('the message of an open call stays in the channel it was posted in', async () => {
  const call = await created(caller)
  await db.update(groups).set({ defChannelId: 'elsewhere' }).where(eq(groups.id, groupId))
  await request(sender, 'POST', `/${call.id}/sent`, { upkeep: 1200 })
  expect(discord.editCallMessage).toHaveBeenLastCalledWith('c', 'message-1', expect.anything())
  await db.update(groups).set({ defChannelId: 'c' }).where(eq(groups.id, groupId))
})

test('a call is made even when Discord cannot be reached, and is then left out of Discord', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  discord.sendCallMessage.mockRejectedValue(new Error('Discord is down'))
  const res = await create(caller)
  expect(res.status).toBe(201)
  const call = (await res.json()) as DefCall

  expect((await request(sender, 'POST', `/${call.id}/sent`, { upkeep: 1200 })).status).toBe(204)
  expect(discord.sendCallMessage).toHaveBeenCalledOnce()
  expect(discord.editCallMessage).not.toHaveBeenCalled()
  expect(quiet).toHaveBeenCalledOnce()
  quiet.mockRestore()
})

test('a member is offered their own synced villages as targets, and nobody else\'s', async () => {
  const offered = async (user: { id: string }) =>
    (await (await request(user, 'GET', `/villages?group=${groupId}`)).json()) as { villages: unknown[] }
  expect((await offered(attacked)).villages).toEqual([{ name: 'Hold', x: 10, y: -20 }])
  expect((await offered(caller)).villages).toEqual([])
  expect((await request(outsider, 'GET', `/villages?group=${groupId}`)).status).toBe(403)
})

test('a village that is not on the map yet can still be called for', async () => {
  const call = await created(caller, { x: 55, y: 55 })
  expect(call.village).toBeNull()
})

test('someone outside the group cannot create, list or see its calls', async () => {
  const call = await created(caller)
  expect((await create(outsider, { x: 1, y: 1 })).status).toBe(403)
  expect((await request(outsider, 'GET', `?group=${groupId}`)).status).toBe(403)
  expect((await request(outsider, 'GET', `/${call.id}`)).status).toBe(404)
  expect((await request(outsider, 'POST', `/${call.id}/sent`, { upkeep: 10 })).status).toBe(404)
  expect((await request(outsider, 'POST', `/${call.id}/cancel`)).status).toBe(404)
  expect((await app.request(`/api/calls?group=${groupId}`)).status).toBe(401)
})

test.each([
  ['coordinates off the map', { x: 401 }],
  ['coordinates that are not whole numbers', { y: 1.5 }],
  ['a landing time in the past', { landsInSeconds: 0 }],
  ['no amount', { upkeepNeeded: null }],
  ['a negative amount', { upkeepNeeded: -5 }],
  ['a note that is too long', { note: 'x'.repeat(501) }],
])('a call with %s is refused', async (_, call) => {
  expect((await create(caller, call)).status).toBe(400)
  expect(await openCalls(caller)).toEqual([])
})

test('a village has one call in progress at a time', async () => {
  const first = await created(caller)
  const second = await create(sender)
  expect(second.status).toBe(409)
  expect(await second.json()).toMatchObject({ callId: first.id })

  expect((await request(caller, 'POST', `/${first.id}/cancel`)).status).toBe(204)
  expect((await create(sender)).status).toBe(201)
})

test('the caller, a def leader and the attacked player can cancel a call, and nobody else', async () => {
  for (const canceller of [caller, leader, attacked]) {
    const call = await created(caller)
    expect((await view(canceller, call.id)).canCancel).toBe(true)
    expect((await request(canceller, 'POST', `/${call.id}/cancel`)).status).toBe(204)
    expect((await view(caller, call.id)).call.status).toBe('cancelled')
  }

  const call = await created(caller)
  expect((await view(sender, call.id)).canCancel).toBe(false)
  expect((await request(sender, 'POST', `/${call.id}/cancel`)).status).toBe(403)
  expect((await view(caller, call.id)).call.status).toBe('open')
})

test('a cancelled call leaves the list and cannot be cancelled again', async () => {
  const call = await created(caller)
  await request(caller, 'POST', `/${call.id}/cancel`)
  expect(await openCalls(caller)).toEqual([])
  expect((await view(caller, call.id)).canCancel).toBe(false)
  expect((await request(caller, 'POST', `/${call.id}/cancel`)).status).toBe(409)
})

test('troops entered by hand count toward the call as unverified', async () => {
  const call = await created(caller)
  expect((await request(sender, 'POST', `/${call.id}/sent`, { upkeep: 1200 })).status).toBe(204)
  expect((await request(sender, 'POST', `/${call.id}/sent`, { upkeep: 300 })).status).toBe(204)
  expect((await request(leader, 'POST', `/${call.id}/sent`, { upkeep: 4000 })).status).toBe(204)

  const { call: seen } = await view(caller, call.id)
  expect(seen.upkeepSent).toEqual({ verified: 0, unverified: 5500 })
  expect(seen.reinforcements.map(({ sender, upkeep, verified }) => ({ sender, upkeep, verified }))).toEqual([
    { sender: 'sender', upkeep: 1200, verified: false },
    { sender: 'sender', upkeep: 300, verified: false },
    { sender: 'leader', upkeep: 4000, verified: false },
  ])
  expect((await openCalls(caller))[0]!.upkeepSent.unverified).toBe(5500)
})

test.each([0, -1, 1.5, 'many', 10_000_001])('sent troops with an upkeep of %s are refused', async (upkeep) => {
  const call = await created(caller)
  expect((await request(sender, 'POST', `/${call.id}/sent`, { upkeep })).status).toBe(400)
  expect((await view(caller, call.id)).call.reinforcements).toEqual([])
})

test('a member can take back their own hand-entered troops, and not somebody else\'s', async () => {
  const call = await created(caller)
  await request(sender, 'POST', `/${call.id}/sent`, { upkeep: 1200 })
  const [entry] = (await view(caller, call.id)).call.reinforcements

  expect((await request(leader, 'DELETE', `/${call.id}/sent/${entry!.id}`)).status).toBe(404)
  expect((await view(caller, call.id)).call.upkeepSent.unverified).toBe(1200)

  expect((await request(sender, 'DELETE', `/${call.id}/sent/${entry!.id}`)).status).toBe(204)
  expect((await view(caller, call.id)).call.reinforcements).toEqual([])
})

test('a call closes at its landing time, keeps what was sent and takes no more', async () => {
  const landing = await created(caller)
  const later = await created(caller, { x: 11 })
  await request(sender, 'POST', `/${landing.id}/sent`, { upkeep: 1200 })
  await db
    .update(defCalls)
    .set({ landingAt: new Date(Date.now() - 1000) })
    .where(eq(defCalls.id, landing.id))

  expect(await closeLandedCalls()).toEqual([{ id: landing.id }])
  expect(discord.editCallMessage.mock.lastCall![2].embeds[0].title).toBe('Landed: Hold (10|-20)')
  expect(await closeLandedCalls()).toEqual([])

  expect((await openCalls(caller)).map((call) => call.id)).toEqual([later.id])
  const { call, canCancel } = await view(caller, landing.id)
  expect(call.status).toBe('landed')
  expect(call.upkeepSent.unverified).toBe(1200)
  expect(canCancel).toBe(false)
  expect((await request(sender, 'POST', `/${landing.id}/sent`, { upkeep: 10 })).status).toBe(409)
  expect((await request(caller, 'POST', `/${landing.id}/cancel`)).status).toBe(409)
})
