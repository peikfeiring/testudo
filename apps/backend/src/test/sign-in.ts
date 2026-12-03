import { vi } from 'vitest'
import { app } from '../app.ts'

// Signs a made-up Discord user in through the real routes, with Discord's side of
// the exchange stubbed, and returns the session cookie.
export async function signIn(discordUser: { id: string; username: string }) {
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
