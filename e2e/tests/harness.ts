import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { chromium, type BrowserContext } from '@playwright/test'
import pg from 'pg'

export const WEB_URL = 'http://localhost:5173'

export const testudoExtension = fileURLToPath(
  new URL('../../apps/extension/.output/chrome-mv3', import.meta.url),
)

// Chrome derives an unpacked extension's id from its absolute path.
export const extensionId = (path: string) =>
  createHash('sha256')
    .update(path)
    .digest('hex')
    .slice(0, 32)
    .replace(/./g, (hex) => String.fromCharCode(97 + parseInt(hex, 16)))

export function launchWithExtension(path: string, proxy?: string) {
  return chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${path}`, `--load-extension=${path}`],
    proxy: proxy ? { server: proxy, bypass: 'localhost' } : undefined,
  })
}

export async function createSignedInUser() {
  const db = new pg.Client(process.env.DATABASE_URL)
  await db.connect()
  const username = 'testudo-e2e'
  const sessionToken = randomBytes(32).toString('base64url')
  const { rows } = await db.query(
    // Marked as just synced, so the backend does not ask Discord about a made-up user.
    'insert into users (discord_user_id, discord_username, memberships_synced_at) values ($1, $2, now()) returning id',
    [`e2e-${randomUUID()}`, username],
  )
  await db.query(
    "insert into sessions (id, user_id, expires_at) values ($1, $2, now() + interval '1 hour')",
    [createHash('sha256').update(sessionToken).digest('hex'), rows[0].id],
  )
  return {
    id: rows[0].id as number,
    username,
    db,
    signIn: (context: BrowserContext) =>
      context.addCookies([{ name: 'session', value: sessionToken, domain: 'localhost', path: '/' }]),
    async remove() {
      await db.query('delete from users where id = $1', [rows[0].id])
      await db.end()
    },
  }
}
