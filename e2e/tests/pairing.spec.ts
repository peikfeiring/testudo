import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { chromium, expect, test } from '@playwright/test'
import pg from 'pg'

const extensionPath = fileURLToPath(
  new URL('../../apps/extension/.output/chrome-mv3', import.meta.url),
)

// Chrome derives an unpacked extension's id from its absolute path.
const extensionId = createHash('sha256')
  .update(extensionPath)
  .digest('hex')
  .slice(0, 32)
  .replace(/./g, (hex) => String.fromCharCode(97 + parseInt(hex, 16)))

test('a signed-in member with the extension installed sees it connect', async () => {
  const db = new pg.Client(process.env.DATABASE_URL)
  await db.connect()
  const username = 'testudo-e2e'
  const sessionToken = randomBytes(32).toString('base64url')
  const { rows } = await db.query(
    'insert into users (discord_user_id, discord_username) values ($1, $2) returning id',
    [`e2e-${randomUUID()}`, username],
  )
  const userId = rows[0].id
  await db.query(
    "insert into sessions (id, user_id, expires_at) values ($1, $2, now() + interval '1 hour')",
    [createHash('sha256').update(sessionToken).digest('hex'), userId],
  )

  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  })
  try {
    await context.addCookies([
      { name: 'session', value: sessionToken, domain: 'localhost', path: '/' },
    ])
    const page = await context.newPage()
    await page.goto('http://localhost:5173')
    await expect(page.getByText('Extension: connected')).toBeVisible()

    await page.goto(`chrome-extension://${extensionId}/popup.html`)
    await expect(page.getByText(`Connected as ${username}`)).toBeVisible()
  } finally {
    await context.close()
    await db.query('delete from users where id = $1', [userId])
    await db.end()
  }
})
