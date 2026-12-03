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
  const worldIds: number[] = []
  return {
    id: rows[0].id as number,
    username,
    db,
    // Puts the user in a new group on a gameworld of its own. The web UI's list of
    // groups is answered here and not by the backend, which would first bring
    // memberships in line with Discord, where this group does not exist.
    async joinGroup(context: BrowserContext, role: 'member' | 'admin' = 'member') {
      const host = `e2e${randomUUID().slice(0, 8)}.x1.europe.travian.com`
      const world = await db.query(
        'insert into gameworlds (host, speed, map_imported_at) values ($1, 1, now()) returning id',
        [host],
      )
      const worldId = Number(world.rows[0].id)
      worldIds.push(worldId)
      const group = await db.query(
        `insert into groups (gameworld_id, name, discord_guild_id, def_channel_id)
         values ($1, 'Sample Group', 'e2e', 'e2e') returning id`,
        [worldId],
      )
      const groupId = Number(group.rows[0].id)
      await db.query(
        'insert into memberships (group_id, gameworld_id, user_id, role) values ($1, $2, $3, $4)',
        [groupId, worldId, rows[0].id, role],
      )
      await context.route('**/api/groups', (route) =>
        route.fulfill({
          json: {
            groups: [{ id: groupId, name: 'Sample Group', gameworld: host, role }],
            conflicts: [],
          },
        }),
      )
      return { host, worldId, groupId }
    },
    signIn: (context: BrowserContext) =>
      context.addCookies([{ name: 'session', value: sessionToken, domain: 'localhost', path: '/' }]),
    async remove() {
      await db.query('delete from gameworlds where id = any($1)', [worldIds])
      await db.query('delete from users where id = $1', [rows[0].id])
      await db.end()
    },
  }
}
