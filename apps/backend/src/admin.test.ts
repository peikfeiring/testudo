import { inArray } from 'drizzle-orm'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import { users } from './db/schema.ts'
import { env } from './env.ts'
import { signIn } from './test/sign-in.ts'

const owner = { id: env.ownerDiscordUserId!, username: 'owner' }
const other = { id: `other-${crypto.randomUUID()}`, username: 'other' }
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

test('the owner sees every user, and bad requests are refused', async () => {
  const res = await app.request('/api/admin/users', { headers: { cookie: ownerSession } })
  const names = ((await res.json()) as { discordUsername: string }[]).map((u) => u.discordUsername)
  expect(names).toEqual(expect.arrayContaining(['owner', 'other']))

  const { id } = await me(otherSession)
  expect((await allow(ownerSession, id, 'yes')).status).toBe(400)
  expect((await allow(ownerSession, 999999999, true)).status).toBe(404)
})
