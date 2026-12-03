import { eq } from 'drizzle-orm'
import { afterAll, afterEach, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import { users } from './db/schema.ts'
import { env } from './env.ts'

const discordUser = { id: `test-${crypto.randomUUID()}`, username: 'testudo-test' }

function stubDiscord() {
  const fetchMock = vi.fn(async (url: string | URL | Request) =>
    String(url).endsWith('/oauth2/token')
      ? Response.json({ access_token: 'discord-access-token' })
      : Response.json(discordUser),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const cookieFrom = (res: Response, name: string) =>
  res.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${name}=`))
    ?.split(';')[0]

afterEach(() => vi.unstubAllGlobals())

afterAll(async () => {
  await db.delete(users).where(eq(users.discordUserId, discordUser.id))
  await db.$client.end()
})

test('rejects a callback whose state does not match the cookie', async () => {
  const fetchMock = stubDiscord()
  const res = await app.request('/api/auth/discord/callback?code=abc&state=forged', {
    headers: { cookie: 'oauth_state=real' },
  })
  expect(res.status).toBe(400)
  expect(fetchMock).not.toHaveBeenCalled()
  expect(cookieFrom(res, 'session')).toBeUndefined()
})

test('rejects a callback with no state cookie', async () => {
  stubDiscord()
  const res = await app.request('/api/auth/discord/callback?code=abc&state=anything')
  expect(res.status).toBe(400)
})

test('signs in, identifies the user, and signs out', async () => {
  stubDiscord()

  const start = await app.request('/api/auth/discord')
  const authorize = new URL(start.headers.get('location')!)
  expect(authorize.origin + authorize.pathname).toBe('https://discord.com/oauth2/authorize')
  expect(authorize.searchParams.get('scope')).toBe('identify')
  const state = authorize.searchParams.get('state')!
  const stateCookie = cookieFrom(start, 'oauth_state')!
  expect(stateCookie).toBe(`oauth_state=${state}`)

  const callback = await app.request(`/api/auth/discord/callback?code=abc&state=${state}`, {
    headers: { cookie: stateCookie },
  })
  expect(callback.status).toBe(302)
  expect(callback.headers.get('location')).toBe(env.webUrl)
  const session = cookieFrom(callback, 'session')!

  const me = await app.request('/api/me', { headers: { cookie: session } })
  expect(await me.json()).toMatchObject({ discordUsername: discordUser.username })

  const logout = await app.request('/api/auth/logout', {
    method: 'POST',
    headers: { cookie: session },
  })
  expect(logout.status).toBe(204)

  const after = await app.request('/api/me', { headers: { cookie: session } })
  expect(after.status).toBe(401)
})

test('reports no user without a session', async () => {
  const res = await app.request('/api/me')
  expect(res.status).toBe(401)
})
