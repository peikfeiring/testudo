import { eq } from 'drizzle-orm'
import { afterAll, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import { extensionTokens, users } from './db/schema.ts'

const discordUser = { id: `test-${crypto.randomUUID()}`, username: 'testudo-pairing-test' }

async function signIn() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith('/oauth2/token')
        ? Response.json({ access_token: 'discord-access-token' })
        : Response.json(discordUser),
    ),
  )
  const start = await app.request('/api/auth/discord')
  const state = new URL(start.headers.get('location')!).searchParams.get('state')!
  const callback = await app.request(`/api/auth/discord/callback?code=abc&state=${state}`, {
    headers: { cookie: `oauth_state=${state}` },
  })
  vi.unstubAllGlobals()
  return callback.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith('session='))!
    .split(';')[0]!
}

const status = (token: string) =>
  app.request('/api/extension/status', { headers: { authorization: `Bearer ${token}` } })

afterAll(async () => {
  await db.delete(users).where(eq(users.discordUserId, discordUser.id))
  await db.$client.end()
})

test('refuses to pair without a session', async () => {
  const res = await app.request('/api/extension/pair', { method: 'POST' })
  expect(res.status).toBe(401)
})

test('pairs a signed-in user, and the token stops working once revoked', async () => {
  const session = await signIn()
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

test('rejects an unknown or missing token', async () => {
  expect((await status('not-a-token')).status).toBe(401)
  expect((await app.request('/api/extension/status')).status).toBe(401)
})
