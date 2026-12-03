import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import { parserFailures, users } from './db/schema.ts'
import { env } from './env.ts'
import { signIn } from './test/sign-in.ts'

const owner = { id: env.ownerDiscordUserId!, username: 'owner' }
const run = crypto.randomUUID().slice(0, 8)
const other = { id: `other-${run}`, username: `Other${run}` }
let ownerSession: string
let otherSession: string

const me = async (session: string) =>
  (await (await app.request('/api/me', { headers: { cookie: session } })).json()) as {
    id: number
    isOwner: boolean
    canCreateGroups: boolean
  }
const allow = (session: string, userId: number, allowed: unknown) =>
  app.request(`/api/admin/users/${userId}/can-create-groups`, {
    method: 'PUT',
    headers: { cookie: session, 'content-type': 'application/json' },
    body: JSON.stringify({ allowed }),
  })

const listed = async (query: string) =>
  (
    (await (
      await app.request(`/api/admin/users${query}`, { headers: { cookie: ownerSession } })
    ).json()) as { discordUsername: string }[]
  ).map((user) => user.discordUsername)

beforeAll(async () => {
  ownerSession = await signIn(owner)
  otherSession = await signIn(other)
})

afterAll(async () => {
  await db.delete(users).where(inArray(users.discordUserId, [owner.id, other.id]))
  await db.$client.end()
})

test('only the owner is told they are the owner', async () => {
  expect((await me(ownerSession)).isOwner).toBe(true)
  expect((await me(otherSession)).isOwner).toBe(false)
})

test('a new user may not create groups until the owner allows it, and the owner can take it back', async () => {
  const { id } = await me(otherSession)
  expect((await me(otherSession)).canCreateGroups).toBe(false)

  expect((await allow(ownerSession, id, true)).status).toBe(204)
  expect((await me(otherSession)).canCreateGroups).toBe(true)

  expect((await allow(ownerSession, id, false)).status).toBe(204)
  expect((await me(otherSession)).canCreateGroups).toBe(false)
})

test('nobody else can list users or grant the right, not even to themselves', async () => {
  const { id } = await me(otherSession)
  expect((await app.request('/api/admin/users', { headers: { cookie: otherSession } })).status).toBe(403)
  expect((await allow(otherSession, id, true)).status).toBe(403)
  expect((await app.request('/api/admin/users')).status).toBe(401)
  expect((await me(otherSession)).canCreateGroups).toBe(false)
})

test('the owner finds a person by part of their Discord name, in any letter case', async () => {
  expect(await listed(`?search=${run.slice(2, 8).toUpperCase()}`)).toEqual([other.username])
  expect(await listed(`?search=nobody-${run}`)).toEqual([])
})

test('a search for % or _ matches those characters, not everybody', async () => {
  expect(await listed('?search=%25')).toEqual([])
  expect(await listed(`?search=${run}_`)).toEqual([])
})

test('without a search the owner sees only the people who may create groups', async () => {
  const { id } = await me(otherSession)
  expect(await listed('')).not.toContain(other.username)

  await allow(ownerSession, id, true)
  expect(await listed('')).toContain(other.username)

  await allow(ownerSession, id, false)
  expect(await listed('')).not.toContain(other.username)
})

test('bad requests are refused', async () => {
  const { id } = await me(otherSession)
  expect((await allow(ownerSession, id, 'yes')).status).toBe(400)
  expect((await allow(ownerSession, 999999999, true)).status).toBe(404)
})

test('the owner sees where parsers failed, the latest first, and nobody else does', async () => {
  const gameworld = `t${run}.x1.europe.travian.com`
  const failure = { gameworld, parser: 'ownPlayer', error: 'TypeError', version: '0.0.1' }
  await db.insert(parserFailures).values([
    { ...failure, page: '/dorf1.php', count: 3, lastSeenAt: new Date('2026-12-01T10:00:00Z') },
    { ...failure, page: '/dorf2.php', lastSeenAt: new Date('2026-12-02T10:00:00Z') },
  ])
  const list = (session: string) =>
    app.request('/api/admin/parser-failures', { headers: { cookie: session } })

  const seen = ((await (await list(ownerSession)).json()) as { gameworld: string }[]).filter(
    (row) => row.gameworld === gameworld,
  )
  expect(seen).toEqual([
    { ...failure, page: '/dorf2.php', count: 1, firstSeenAt: expect.any(String), lastSeenAt: '2026-12-02T10:00:00.000Z' },
    { ...failure, page: '/dorf1.php', count: 3, firstSeenAt: expect.any(String), lastSeenAt: '2026-12-01T10:00:00.000Z' },
  ])
  expect((await list(otherSession)).status).toBe(403)
  expect((await app.request('/api/admin/parser-failures')).status).toBe(401)

  await db.delete(parserFailures).where(eq(parserFailures.gameworld, gameworld))
})
