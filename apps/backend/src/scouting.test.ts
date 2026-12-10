import type { ScoutRequest } from '@testudo/protocol'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import { gameworlds, groups, mapVillages, memberships, scoutRequests, users } from './db/schema.ts'
import { signIn } from './test/sign-in.ts'

const run = crypto.randomUUID().slice(0, 8)
const GUILD = `guild-${run}`

// A made-up Discord server: everyone but the outsider is in it.
vi.mock('./discord.ts', () => ({
  guildMember: async (guildId: string, userId: string) =>
    guildId !== GUILD || userId.startsWith('outsider') ? null : { canManage: false },
}))

const host = `t${run}.x1.europe.travian.com`
const asker = { id: `asker-${run}`, username: 'asker' }
const scout = { id: `scout-${run}`, username: 'scout' }
const other = { id: `other-${run}`, username: 'other' }
const leader = { id: `leader-${run}`, username: 'leader' }
const outsider = { id: `outsider-${run}`, username: 'outsider' }
const everyone = [asker, scout, other, leader, outsider]
const sessions: Record<string, string> = {}
let groupId: number

const request = (user: { id: string }, method: string, path: string, body?: unknown) =>
  app.request(`/api/scouting${path}`, {
    method,
    headers: { cookie: sessions[user.id]!, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const ask = (user: { id: string }, wish: Record<string, unknown> = {}) =>
  request(user, 'POST', '', { groupId, x: 55, y: -66, ...wish })
const asked = async (user: { id: string }, wish: Record<string, unknown> = {}) =>
  (await (await ask(user, wish)).json()) as ScoutRequest
const open = async (user: { id: string }) =>
  ((await (await request(user, 'GET', `?group=${groupId}`)).json()) as { requests: ScoutRequest[] })
    .requests
const errorOf = async (res: Response) => ((await res.json()) as { error: string }).error

beforeAll(async () => {
  for (const user of everyone) sessions[user.id] = await signIn(user)
  const [world] = await db.insert(gameworlds).values({ host, speed: 1 }).returning()
  const [group] = await db
    .insert(groups)
    .values({ gameworldId: world!.id, name: 'Shield', discordGuildId: GUILD, defChannelId: 'c' })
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
    x: 55,
    y: -66,
    name: 'Raven Rock',
    travianPlayerId: 777,
    playerName: 'Ulf',
    population: 300,
  })
})

beforeEach(async () => {
  await db.delete(scoutRequests).where(eq(scoutRequests.groupId, groupId))
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  for (const user of everyone) await db.delete(users).where(eq(users.discordUserId, user.id))
  await db.$client.end()
})

test('a member asks for a village to be scouted, and the group sees it with the village from the map', async () => {
  const res = await ask(asker, { note: '  troops and wall  ' })
  expect(res.status).toBe(201)

  expect(await open(other)).toMatchObject([
    {
      groupId,
      x: 55,
      y: -66,
      village: { name: 'Raven Rock', player: 'Ulf' },
      note: 'troops and wall',
      requestedBy: { name: 'asker' },
      scout: null,
    },
  ])
})

test('a village the map does not know can be asked for, and has no name', async () => {
  const wish = await asked(asker, { x: 1, y: 2 })
  expect(wish).toMatchObject({ x: 1, y: 2, village: null, note: null })
})

test('a village has one request at a time, and the second asker is pointed to the first', async () => {
  const first = await asked(asker)

  const second = await ask(other)
  expect(second.status).toBe(409)
  expect(await second.json()).toMatchObject({ requestId: first.id })
  expect(await open(asker)).toHaveLength(1)
})

test('what is not a place on the map, or a note too long to read, is refused', async () => {
  expect((await ask(asker, { x: 401 })).status).toBe(400)
  expect((await ask(asker, { y: 'north' })).status).toBe(400)
  expect((await ask(asker, { note: 'x'.repeat(201) })).status).toBe(400)
  expect(await open(asker)).toEqual([])
})

test('a member says they will scout it, and the group sees who', async () => {
  const wish = await asked(asker)

  expect((await request(scout, 'POST', `/${wish.id}/scout`)).status).toBe(204)
  expect(await open(asker)).toMatchObject([{ id: wish.id, scout: { name: 'scout' } }])
})

test('one member scouts a village at a time, until they step back', async () => {
  const wish = await asked(asker)
  await request(scout, 'POST', `/${wish.id}/scout`)

  const late = await request(other, 'POST', `/${wish.id}/scout`)
  expect(late.status).toBe(409)
  expect(await errorOf(late)).toBe('scout is already scouting it.')
  expect((await request(other, 'DELETE', `/${wish.id}/scout`)).status).toBe(409)
  expect(await open(asker)).toMatchObject([{ scout: { name: 'scout' } }])

  expect((await request(scout, 'DELETE', `/${wish.id}/scout`)).status).toBe(204)
  expect(await open(asker)).toMatchObject([{ scout: null }])
  expect((await request(other, 'POST', `/${wish.id}/scout`)).status).toBe(204)
  expect(await open(asker)).toMatchObject([{ scout: { name: 'other' } }])
})

test('saying it twice changes nothing', async () => {
  const wish = await asked(asker)
  await request(scout, 'POST', `/${wish.id}/scout`)

  expect((await request(scout, 'POST', `/${wish.id}/scout`)).status).toBe(204)
  expect(await open(asker)).toMatchObject([{ scout: { name: 'scout' } }])
})

test('whoever asked can cancel the request, and the village can then be asked for again', async () => {
  const wish = await asked(asker)

  expect((await request(asker, 'POST', `/${wish.id}/cancel`)).status).toBe(204)
  expect(await open(other)).toEqual([])
  expect((await request(scout, 'POST', `/${wish.id}/scout`)).status).toBe(409)
  expect((await request(asker, 'POST', `/${wish.id}/cancel`)).status).toBe(409)
  expect((await ask(other)).status).toBe(201)
})

test('a def leader can cancel a request of somebody else, and another member cannot', async () => {
  const wish = await asked(asker)

  expect((await request(other, 'POST', `/${wish.id}/cancel`)).status).toBe(403)
  expect(await open(asker)).toHaveLength(1)
  expect((await request(leader, 'POST', `/${wish.id}/cancel`)).status).toBe(204)
  expect(await open(asker)).toEqual([])
})

test('somebody outside the group can neither see, ask, scout nor cancel', async () => {
  const wish = await asked(asker)

  expect((await request(outsider, 'GET', `?group=${groupId}`)).status).toBe(403)
  expect((await ask(outsider, { x: 3, y: 4 })).status).toBe(403)
  expect((await request(outsider, 'POST', `/${wish.id}/scout`)).status).toBe(404)
  expect((await request(outsider, 'POST', `/${wish.id}/cancel`)).status).toBe(404)
  expect(await open(asker)).toMatchObject([{ id: wish.id, scout: null }])
})

test('nobody is told anything without signing in', async () => {
  const res = await app.request(`/api/scouting?group=${groupId}`)
  expect(res.status).toBe(401)
})
