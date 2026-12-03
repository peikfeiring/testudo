import { expect, test } from '@playwright/test'
import { createSignedInUser, WEB_URL } from './harness.ts'

test('a member calls for defense, logs the troops they sent and cancels the call', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  const host = `e2e${Date.now()}.x1.europe.travian.com`
  const world = await user.db.query(
    'insert into gameworlds (host, speed, map_imported_at) values ($1, 1, now()) returning id',
    [host],
  )
  const worldId = world.rows[0].id
  try {
    await user.db.query(
      `insert into map_villages (gameworld_id, x, y, name, travian_player_id, player_name, population)
       values ($1, 12, -34, 'Sample Village', 7, 'Sample Player', 50)`,
      [worldId],
    )
    const group = await user.db.query(
      `insert into groups (gameworld_id, name, discord_guild_id, def_channel_id)
       values ($1, 'Sample Group', 'e2e', 'e2e') returning id`,
      [worldId],
    )
    const groupId = Number(group.rows[0].id)
    await user.db.query(
      "insert into memberships (group_id, gameworld_id, user_id, role) values ($1, $2, $3, 'member')",
      [groupId, worldId, user.id],
    )
    // The real list of groups first brings memberships in line with Discord, which
    // knows nothing of this group and would take the membership away.
    await page.route('**/api/groups', (route) =>
      route.fulfill({
        json: {
          groups: [{ id: groupId, name: 'Sample Group', gameworld: host, role: 'member' }],
          conflicts: [],
        },
      }),
    )
    await user.signIn(context)

    await page.goto(WEB_URL)
    await page.getByRole('link', { name: 'Def calls' }).click()
    await expect(page.getByText('No village is calling for defense right now.')).toBeVisible()

    await page.getByLabel('x coordinate').fill('12')
    await page.getByLabel('y coordinate').fill('-34')
    await expect(page.getByText('Sample Village, a village of Sample Player.')).toBeVisible()
    await page.getByLabel('Lands in').fill('1:00:00')
    await page.getByLabel('Defense needed').fill('1000')
    await page.getByLabel('Note').fill('Two rams')
    await page.getByRole('button', { name: 'Call for defense' }).click()

    await expect(page.getByRole('heading', { name: 'Sample Village' })).toBeVisible()
    await expect(page.getByText(/Lands in 0:59:\d\d/)).toBeVisible()
    await expect(page.getByText('0 of 1,000 sent')).toBeVisible()
    await expect(page.getByText('Two rams')).toBeVisible()

    await page.getByLabel('Troops you sent').fill('400')
    await page.getByRole('button', { name: 'Log sent troops' }).click()
    await expect(page.getByText('400 of 1,000 sent, 400 unverified')).toBeVisible()

    await page.getByRole('link', { name: 'Def calls' }).click()
    await expect(page.getByRole('link', { name: /Sample Village \(12\|-34\)/ })).toContainText(
      '400 of 1,000 sent',
    )
    await page.getByRole('link', { name: /Sample Village/ }).click()

    await page.getByRole('button', { name: 'Remove' }).click()
    await expect(page.getByText('0 of 1,000 sent')).toBeVisible()

    page.on('dialog', (dialog) => void dialog.accept())
    await page.getByRole('button', { name: 'Cancel call' }).click()
    await expect(page.getByText('Cancelled')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Log sent troops' })).toBeHidden()
  } finally {
    await user.db.query('delete from gameworlds where id = $1', [worldId])
    await user.remove()
  }
})
