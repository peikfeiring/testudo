import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import { extensionTokens, gameworlds, groups, users } from './db/schema.ts'
import { signIn } from './test/sign-in.ts'

const run = crypto.randomUUID().slice(0, 8)
const GUILD = `guild-${run}`
const host = `t${run}.x1.europe.travian.com`
const discordUser = { id: `member-${run}`, username: 'testudo-pairing-test' }
const loner = { id: `loner-${run}`, username: 'testudo-loner' }

// A made-up Discord server with a group, which the loner is not in.
vi.mock('./discord.ts', () => ({
  guildMember: async (guildId: string, userId: string) =>
    guildId === GUILD && userId.startsWith('member') ? { roleIds: [], canManage: false } : null,
}))

const status = (token: string) =>
  app.request('/api/extension/status', { headers: { authorization: `Bearer ${token}` } })

beforeAll(async () => {
  const [world] = await db.insert(gameworlds).values({ host, speed: 1 }).returning()
  await db
    .insert(groups)
    .values({ gameworldId: world!.id, name: 'Shield', discordGuildId: GUILD, defChannelId: 'c' })
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  for (const user of [discordUser, loner]) {
    await db.delete(users).where(eq(users.discordUserId, user.id))
  }
  await db.$client.end()
})

test('refuses to pair without a session', async () => {
  const res = await app.request('/api/extension/pair', { method: 'POST' })
  expect(res.status).toBe(401)
})

test('refuses to pair a signed-in user who is in no group', async () => {
  const session = await signIn(loner)
  const pair = await app.request('/api/extension/pair', {
    method: 'POST',
    headers: { cookie: session },
  })
  expect(pair.status).toBe(403)
  expect(await pair.json()).not.toHaveProperty('token')

  const [user] = await db.select().from(users).where(eq(users.discordUserId, loner.id))
  expect(await db.select().from(extensionTokens).where(eq(extensionTokens.userId, user!.id))).toEqual([])
})

test('pairs a signed-in member of a group, and the token stops working once revoked', async () => {
  const session = await signIn(discordUser)
  const pair = await app.request('/api/extension/pair', {
    method: 'POST',
    headers: { cookie: session },
  })
  const { token } = (await pair.json()) as { token: string }

  const connected = await status(token)
  expect(await connected.json()).toEqual({ discordUsername: discordUser.username })

  const stored = await db.select().from(extensionTokens)
  expect(stored.some((row) => row.id === token)).toBe(false)

  const [user] = await db.select().from(users).where(eq(users.discordUserId, discordUser.id))
  await db.delete(extensionTokens).where(eq(extensionTokens.userId, user!.id))
  expect((await status(token)).status).toBe(401)
})

test('keeps the five pairings a member made last, and drops the ones before', async () => {
  const session = await signIn(discordUser)
  const tokens: string[] = []
  for (let pairing = 0; pairing < 6; pairing += 1) {
    const pair = await app.request('/api/extension/pair', {
      method: 'POST',
      headers: { cookie: session },
    })
    tokens.push(((await pair.json()) as { token: string }).token)
  }
  expect((await status(tokens[0]!)).status).toBe(401)
  for (const token of tokens.slice(1)) expect((await status(token)).status).toBe(200)
})

test('a member disconnects every paired extension at once, and nobody else\'s', async () => {
  const unpair = (cookie?: string) =>
    app.request('/api/extension/unpair', { method: 'POST', headers: cookie ? { cookie } : {} })
  const session = await signIn(discordUser)
  const pair = () => app.request('/api/extension/pair', { method: 'POST', headers: { cookie: session } })
  const first = ((await (await pair()).json()) as { token: string }).token
  const second = ((await (await pair()).json()) as { token: string }).token

  expect((await unpair()).status).toBe(401)
  expect((await unpair(await signIn(loner))).status).toBe(204)
  expect((await status(first)).status).toBe(200)

  expect((await unpair(session)).status).toBe(204)
  expect((await status(first)).status).toBe(401)
  expect((await status(second)).status).toBe(401)
})

test('rejects an unknown or missing token', async () => {
  expect((await status('not-a-token')).status).toBe(401)
  expect((await app.request('/api/extension/status')).status).toBe(401)
})
