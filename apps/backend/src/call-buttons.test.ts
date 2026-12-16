import type { DefCall } from '@testudo/protocol'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { isOurCallMessage, pressCallButton } from './call-buttons.ts'
import { db } from './db/client.ts'
import { defCalls, gameworlds, groups, memberships, pledges, reinforcements, users } from './db/schema.ts'
import { signIn } from './test/sign-in.ts'

const run = crypto.randomUUID().slice(0, 8)
const GUILD = `guild-${run}`

const discord = vi.hoisted(() => ({ messages: 0 }))
vi.mock('./discord.ts', () => ({
  guildMember: async (guildId: string, userId: string) =>
    guildId !== GUILD || userId.startsWith('outsider') ? null : { canManage: false },
  sendCallMessage: async () => `message-${run}-${(discord.messages += 1)}`,
  editCallMessage: async () => {},
}))

const host = `t${run}.x1.europe.travian.com`
const caller = { id: `caller-${run}`, username: 'caller' }
const newcomer = { id: `newcomer-${run}`, username: 'newcomer' }
const leader = { id: `leader-${run}`, username: 'leader' }
const outsider = { id: `outsider-${run}`, username: 'outsider' }
let session: string
let groupId: number
let call: DefCall
let messageId: string

const seen = async () =>
  (
    (await (
      await app.request(`/api/calls/${call.id}`, { headers: { cookie: session } })
    ).json()) as { call: DefCall }
  ).call

beforeAll(async () => {
  session = await signIn(caller)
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
  await signIn(leader)
  const [leaderUser] = await db.select().from(users).where(eq(users.discordUserId, leader.id))
  await db.insert(memberships).values({
    groupId,
    gameworldId: world!.id,
    userId: leaderUser!.id,
    role: 'member',
    givenRole: 'def_leader',
  })
})

beforeEach(async () => {
  await db.delete(pledges).where(eq(pledges.groupId, groupId))
  await db.delete(reinforcements).where(eq(reinforcements.groupId, groupId))
  await db.delete(defCalls).where(eq(defCalls.groupId, groupId))
  const res = await app.request('/api/calls', {
    method: 'POST',
    headers: { cookie: session, 'content-type': 'application/json' },
    body: JSON.stringify({ groupId, x: 10, y: -20, landsInSeconds: 3600, upkeepNeeded: 5000 }),
  })
  call = (await res.json()) as DefCall
  messageId = `message-${run}-${discord.messages}`
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  for (const user of [caller, newcomer, leader, outsider]) {
    await db.delete(users).where(eq(users.discordUserId, user.id))
  }
  await db.$client.end()
})

test('only a button on the message posted for the call, in the group\'s own server, is answered', async () => {
  expect(await isOurCallMessage(call.id, GUILD, messageId)).toBe(true)
  expect(await isOurCallMessage(call.id, GUILD, 'some-other-message')).toBe(false)
  expect(await isOurCallMessage(call.id, 'some-other-server', messageId)).toBe(false)
  expect(await isOurCallMessage(call.id + 1000, GUILD, messageId)).toBe(false)
  expect(await isOurCallMessage(Number('x'), GUILD, messageId)).toBe(false)
  expect(await isOurCallMessage(call.id, null, undefined)).toBe(false)
})

test('a member who never opened the web UI can answer a call, and change their answer', async () => {
  expect(await pressCallButton(newcomer, call.id, 'sending')).toBeNull()
  expect((await seen()).pledges).toMatchObject([{ user: 'newcomer', response: 'sending' }])

  expect(await pressCallButton(newcomer, call.id, 'cant_help')).toBeNull()
  expect((await seen()).pledges).toMatchObject([{ user: 'newcomer', response: 'cant_help' }])
})

test.each(['2500', '2,500', '2 500', '2.500'])('sent troops written as "%s" are logged as 2500 unverified', async (text) => {
  expect(await pressCallButton(newcomer, call.id, 'sent', text)).toBeNull()
  expect((await seen()).upkeepSent).toEqual({ verified: 0, unverified: 2500 })
})

test.each(['', 'lots', '0', '-5', '2k'])('sent troops written as "%s" are refused with an explanation', async (text) => {
  expect(await pressCallButton(newcomer, call.id, 'sent', text)).toMatch(/whole number/)
  expect((await seen()).reinforcements).toEqual([])
})

test('someone who is not in the group\'s Discord server gets nowhere', async () => {
  for (const action of ['sending', 'sent', 'cancel'] as const) {
    expect(await pressCallButton(outsider, call.id, action, '100')).toMatch(/no such call/)
  }
  const now = await seen()
  expect([now.status, now.pledges, now.reinforcements]).toEqual(['open', [], []])
})

test('cancelling from Discord follows the same rule as in the web UI', async () => {
  expect(await pressCallButton(newcomer, call.id, 'cancel')).toMatch(/Only the attacked player/)
  expect((await seen()).status).toBe('open')

  expect(await pressCallButton(leader, call.id, 'cancel')).toBeNull()
  expect((await seen()).status).toBe('cancelled')

  expect(await pressCallButton(newcomer, call.id, 'sending')).toMatch(/closed/)
})
