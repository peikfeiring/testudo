import { expect, test } from '@playwright/test'
import { createSignedInUser, WEB_URL } from './harness.ts'

test('a member finds the inactive villages near one of their own', async ({ context, page }) => {
  const user = await createSignedInUser()
  try {
    const { worldId, groupId } = await user.joinGroup(context)
    await user.db.query(
      `insert into map_villages
         (gameworld_id, x, y, name, travian_player_id, player_name, travian_alliance_id, alliance_tag, population)
       values ($1, 10, 10, 'Home', 7, 'Sample Player', null, null, 300),
              ($1, 13, 14, 'Quiet Village', 8, 'Sleeper', 5, 'ZZZ', 120),
              ($1, 10, 12, 'Busy Village', 9, 'Builder', null, null, 400),
              ($1, 10, 40, 'Far Village', 10, 'Faraway', null, null, 90)`,
      [worldId],
    )
    // Testudo has followed the gameworld for ten days. The builder grew last night,
    // the others have not grown in six days.
    await user.db.query(
      `insert into map_players (gameworld_id, travian_player_id, population, grew_at, first_seen_at)
       values ($1, 7, 300, now(), now() - interval '10 days'),
              ($1, 8, 520, now() - interval '6 days 1 hour', now() - interval '10 days'),
              ($1, 9, 400, now() - interval '1 hour', now() - interval '10 days'),
              ($1, 10, 90, now() - interval '6 days 1 hour', now() - interval '10 days')`,
      [worldId],
    )
    const account = await user.db.query(
      "insert into accounts (group_id, travian_player_id, name) values ($1, 7, 'Sample Player') returning id",
      [groupId],
    )
    await user.db.query(
      'insert into account_users (group_id, account_id, user_id) values ($1, $2, $3)',
      [groupId, account.rows[0].id, user.id],
    )
    await user.db.query(
      `insert into villages (group_id, account_id, travian_village_id, name, x, y)
       values ($1, $2, 1, 'Home', 10, 10)`,
      [groupId, account.rows[0].id],
    )
    await user.signIn(context)

    await page.goto(WEB_URL)
    await page.getByRole('link', { name: 'Tools' }).click()
    await expect(page.getByRole('heading', { name: 'Inactive finder' })).toBeVisible()
    await expect(page.getByLabel('Around')).toHaveValue('0')
    await expect(page.getByLabel('Within')).toHaveValue('20')
    await expect(page.getByLabel('No growth for at least')).toHaveValue('3')
    await page.getByRole('button', { name: 'Find inactive villages' }).click()

    const found = page.getByRole('list', { name: 'Inactive villages' }).getByRole('listitem')
    await expect(found).toHaveCount(1)
    await expect(found).toContainText('Quiet Village (13|14)')
    await expect(found).toContainText("Sleeper of ZZZ, population 120 of the player's 520, 5.0 fields away")
    await expect(found).toContainText('No growth for 6 days')

    await page.getByLabel('Within').fill('40')
    await page.getByRole('button', { name: 'Find inactive villages' }).click()
    await expect(found).toHaveCount(2)
    await expect(found.nth(1)).toContainText('Far Village (10|40)')

    await page.getByLabel('Around').selectOption({ label: 'Another place, by coordinates' })
    // The dropdown's own label takes in its options, one of which reads "by coordinates".
    await page.getByLabel('x coordinate', { exact: true }).fill('10')
    await page.getByLabel('y coordinate', { exact: true }).fill('39')
    await page.getByLabel('Within').fill('2')
    await page.getByRole('button', { name: 'Find inactive villages' }).click()
    await expect(found).toHaveCount(1)
    await expect(found).toContainText('Far Village (10|40)')

    await page.getByLabel('No growth for at least').fill('7')
    await page.getByRole('button', { name: 'Find inactive villages' }).click()
    await expect(page.getByRole('status')).toHaveText('No inactive village that near.')
    await page.getByLabel('No growth for at least').fill('30')
    await page.getByRole('button', { name: 'Find inactive villages' }).click()
    await expect(page.getByRole('status')).toHaveText(
      'Testudo has followed this gameworld for 10 days, so it cannot yet know of anybody who has stood still for 30 days.',
    )

    await page.getByRole('link', { name: 'Dashboard' }).click()
    await expect(page.getByRole('heading', { name: 'Active def calls' })).toBeVisible()
  } finally {
    await user.remove()
  }
})
