import { createHash, randomBytes } from 'node:crypto'
import { and, eq, gt } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { db } from './db/client.ts'
import { sessions, users } from './db/schema.ts'
import { env } from './env.ts'

const SESSION_COOKIE = 'session'
const STATE_COOKIE = 'oauth_state'
const SESSION_SECONDS = 30 * 24 * 60 * 60

const redirectUri = `${env.publicUrl}/api/auth/discord/callback`
const secure = env.publicUrl.startsWith('https:')

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export async function sessionUser(c: Context) {
  const token = getCookie(c, SESSION_COOKIE)
  if (!token) return null
  const [user] = await db
    .select({
      id: users.id,
      discordUserId: users.discordUserId,
      discordUsername: users.discordUsername,
      canCreateGroups: users.canCreateGroups,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, hashToken(token)), gt(sessions.expiresAt, new Date())))
  return user ?? null
}

async function fetchDiscordUser(code: string) {
  const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: env.discordClientId,
      client_secret: env.discordClientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    }),
  })
  if (!tokenRes.ok) return null
  const { access_token } = (await tokenRes.json()) as { access_token: string }

  const userRes = await fetch('https://discord.com/api/users/@me', {
    headers: { authorization: `Bearer ${access_token}` },
  })
  if (!userRes.ok) return null
  return (await userRes.json()) as { id: string; username: string }
}

export const auth = new Hono()
  .get('/discord', (c) => {
    const state = randomBytes(32).toString('base64url')
    setCookie(c, STATE_COOKIE, state, {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      path: '/api/auth',
      maxAge: 600,
    })
    const url = new URL('https://discord.com/oauth2/authorize')
    url.search = new URLSearchParams({
      client_id: env.discordClientId,
      response_type: 'code',
      scope: 'identify',
      redirect_uri: redirectUri,
      state,
    }).toString()
    return c.redirect(url.toString())
  })
  .get('/discord/callback', async (c) => {
    const state = getCookie(c, STATE_COOKIE)
    deleteCookie(c, STATE_COOKIE, { path: '/api/auth' })
    if (c.req.query('error')) return c.redirect(env.webUrl)

    const code = c.req.query('code')
    if (!code || !state || c.req.query('state') !== state) {
      return c.text('Sign-in failed. Please try again.', 400)
    }
    const discordUser = await fetchDiscordUser(code)
    if (!discordUser) return c.text('Discord did not confirm the sign-in. Please try again.', 502)

    const [user] = await db
      .insert(users)
      .values({ discordUserId: discordUser.id, discordUsername: discordUser.username })
      .onConflictDoUpdate({
        target: users.discordUserId,
        set: { discordUsername: discordUser.username },
      })
      .returning({ id: users.id })

    const token = randomBytes(32).toString('base64url')
    await db.insert(sessions).values({
      id: hashToken(token),
      userId: user!.id,
      expiresAt: new Date(Date.now() + SESSION_SECONDS * 1000),
    })
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      path: '/',
      maxAge: SESSION_SECONDS,
    })
    return c.redirect(env.webUrl)
  })
  .post('/logout', async (c) => {
    const token = getCookie(c, SESSION_COOKIE)
    if (token) await db.delete(sessions).where(eq(sessions.id, hashToken(token)))
    deleteCookie(c, SESSION_COOKIE, { path: '/' })
    return c.body(null, 204)
  })
