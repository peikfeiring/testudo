import { expect, test } from '@playwright/test'
import { createSignedInUser, WEB_URL } from './harness.ts'

test('an admin links the group to its alliance and sees how much of it is in Testudo', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const { worldId, groupId } = await user.joinGroup(context, 'admin')
    await user.db.query(
      `insert into map_villages
         (gameworld_id, x, y, name, travian_player_id, player_name, travian_alliance_id, alliance_tag, population)
       values ($1, 1, 1, 'First', 7, 'Sample Player', 3, 'WALL', 120),
              ($1, 2, 2, 'Second', 8, 'Another Player', 3, 'WALL', 80),
              ($1, 3, 3, 'Third', 9, 'Stranger', 4, 'GATE', 50)`,
      [worldId],
    )
    const account = await user.db.query(
      "insert into accounts (group_id, travian_player_id, name) values ($1, 7, 'Sample Player') returning id",
      [groupId],
    )
    await user.db.query(
      "insert into villages (group_id, account_id, travian_village_id, name, x, y) values ($1, $2, 1, 'First', 1, 1)",
      [groupId, account.rows[0].id],
    )
    await user.signIn(context)

    await page.goto(WEB_URL)
    await expect(page.getByText('Accounts synced')).toBeVisible()
    await expect(page.getByText('0 of 2 in place')).toBeVisible()
    await expect(page.getByText('Villages: not read yet')).toBeVisible()
    await page.getByRole('link', { name: 'Choose the alliance' }).click()
    await page.getByLabel('Alliance of this group').selectOption({ label: 'WALL · 2 players' })
    await page.getByRole('button', { name: 'Save alliance' }).click()
    await expect(page.getByRole('status')).toHaveText('Saved')

    await page.getByRole('link', { name: 'Dashboard' }).click()
    await expect(page.getByText('WALL players in Testudo')).toBeVisible()
    await expect(page.getByText('1 / 2')).toBeVisible()
    await expect(
      page.getByText('On the map WALL has 2 players, 2 villages and a population of 200.'),
    ).toBeVisible()

    await page.getByRole('link', { name: 'Group settings' }).click()
    await expect(page.getByLabel('Alliance of this group')).toHaveValue('3')

    // The alliance's other player joins, so nobody is missing any more.
    await user.db.query(
      "insert into accounts (group_id, travian_player_id, name) values ($1, 8, 'Another Player')",
      [groupId],
    )
    await page.getByRole('link', { name: 'Dashboard' }).click()
    await expect(page.getByRole('heading', { name: 'Active def calls' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Alliance status' })).toBeHidden()
  } finally {
    await user.remove()
  }
})

test('somebody who is not a leader of the group does not see who has joined', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const { groupId } = await user.joinGroup(context)
    await user.db.query(
      "insert into accounts (group_id, travian_player_id, name) values ($1, 7, 'Sample Player')",
      [groupId],
    )
    await user.signIn(context)

    await page.goto(WEB_URL)
    await expect(page.getByText('0 of 2 in place')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Active def calls' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Alliance status' })).toBeHidden()
    await expect(page.getByText('Sample Player')).toBeHidden()
  } finally {
    await user.remove()
  }
})
