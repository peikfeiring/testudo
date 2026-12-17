import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { BrowserContext, Page } from '@playwright/test'
import pg from 'pg'

export const WEB_URL = 'http://localhost:5173'

// A made-up address for a game page to be at. A browser copies links as full
// addresses, so the page has to have one of its own.
const GAME_PAGE = 'http://game.example/build.php'

// Copies a page the way a player does in the game, by selecting all of it and
// copying, and pastes it into Testudo's dashboard: into its box, or wherever the
// player happens to be on the dashboard. What Testudo gets is what the browser puts
// on the clipboard for a copied page.
export async function copyAndPaste(
  context: BrowserContext,
  dashboard: Page,
  html: string,
  { intoBox = true } = {},
) {
  await context.route(GAME_PAGE, (route) => route.fulfill({ contentType: 'text/html', body: html }))
  const game = await context.newPage()
  await game.goto(GAME_PAGE)
  await game.keyboard.press('ControlOrMeta+A')
  await game.keyboard.press('ControlOrMeta+C')
  await game.close()
  await context.unroute(GAME_PAGE)
  if (intoBox) await dashboard.getByLabel('Paste a game page').focus()
  await dashboard.keyboard.press('ControlOrMeta+V')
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
        `insert into groups (gameworld_id, name, discord_guild_id, def_channel_id, scout_channel_id)
         values ($1, 'Sample Group', 'e2e', 'e2e', 'e2e') returning id`,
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
