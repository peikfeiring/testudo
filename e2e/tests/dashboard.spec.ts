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
    await expect(page.getByText('0 of 1 in place')).toBeVisible()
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
    await expect(page.getByText('0 of 1 in place')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Active def calls' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Alliance status' })).toBeHidden()
    await expect(page.getByText('Sample Player')).toBeHidden()
  } finally {
    await user.remove()
  }
})

test('a member sees the villages under attack and calls for defense for one of them', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const { worldId, groupId } = await user.joinGroup(context)
    await user.db.query(
      `insert into map_villages (gameworld_id, x, y, name, travian_player_id, player_name, population)
       values ($1, 20, 20, 'Far Village', 8, 'Another Player', 80)`,
      [worldId],
    )
    const accounts = await user.db.query(
      `insert into accounts (group_id, travian_player_id, name)
       values ($1, 7, 'Sample Player'), ($1, 8, 'Another Player') returning id`,
      [groupId],
    )
    const [mine, theirs] = accounts.rows.map((row) => row.id)
    await user.db.query(
      'insert into account_users (group_id, account_id, user_id) values ($1, $2, $3)',
      [groupId, mine, user.id],
    )
    // Half a minute past five: the age is worked out against the browser's clock,
    // which need not agree with the database's to the second.
    await user.db.query(
      `insert into villages
         (group_id, account_id, travian_village_id, name, x, y, under_attack, attacks_read_at)
       values ($1, $2, 1, 'First Village', 1, 1, false, now()),
              ($1, $2, 2, 'Second Village', 2, 2, true, now()),
              ($1, $3, 3, 'Far Village', 20, 20, true, now() - interval '330 seconds'),
              ($1, $3, 4, 'Old Village', 30, 30, true, now() - interval '25 hours')`,
      [groupId, mine, theirs],
    )
    // A village whose rally point showed one attack, which has landed. A page marked
    // the village after that reading and before the landing.
    await user.db.query(
      `insert into villages
         (group_id, account_id, travian_village_id, name, x, y, under_attack, attacks_read_at, attack_list_read_at)
       values ($1, $2, 5, 'Hit Village', 40, 40, true, now() - interval '9 minutes', now() - interval '10 minutes')`,
      [groupId, theirs],
    )
    await user.db.query(
      `with landed as (
         insert into def_calls (group_id, target_x, target_y, landing_at, status)
         values ($1, 40, 40, now() - interval '8 minutes', 'landed') returning id
       )
       insert into incoming_attacks (group_id, def_call_id, target_x, target_y, origin_x, origin_y, landing_at, wave)
       select $1, id, 40, 40, 9, 9, now() - interval '8 minutes', 0 from landed`,
      [groupId],
    )
    await user.signIn(context)

    await page.goto(WEB_URL)
    const attacked = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Villages under attack' }) })
      .getByRole('listitem')
    await expect(attacked).toHaveCount(3)
    await expect(attacked.nth(0)).toContainText('Second Village (2|2)')
    await expect(attacked.nth(0)).toContainText('Under attack')
    await expect(attacked.nth(1)).toContainText('Far Village (20|20)')
    await expect(attacked.nth(1)).toContainText('Another Player, read 5 min ago')
    await expect(attacked.nth(2)).toContainText('Hit Village (40|40)')
    await expect(attacked.nth(2)).toContainText('Seen attacks landed')
    await expect(attacked.nth(2)).not.toContainText('Under attack')

    await attacked.nth(1).getByRole('link', { name: 'Call for defense' }).click()
    await expect(page.getByLabel('x coordinate', { exact: true })).toHaveValue('20')
    await expect(page.getByLabel('y coordinate', { exact: true })).toHaveValue('20')
    await expect(page.getByText('Far Village, a village of Another Player.')).toBeVisible()
    await page.getByLabel('Lands in').fill('1:00:00')
    await page.getByLabel('Defense needed').fill('1000')
    await page.getByRole('button', { name: 'Call for defense' }).click()
    await expect(page.getByRole('heading', { name: 'Far Village' })).toBeVisible()

    await page.getByRole('link', { name: 'Dashboard' }).click()
    await expect(attacked.nth(1).getByRole('link', { name: 'Call for defense' })).toBeHidden()
    await attacked.nth(1).getByRole('link', { name: 'Open call' }).click()
    await expect(page.getByRole('heading', { name: 'Far Village' })).toBeVisible()

    await page.getByRole('link', { name: 'Dashboard' }).click()
    await attacked.nth(0).getByRole('link', { name: 'Call for defense' }).click()
    await expect(page.getByLabel('Attacked village')).toHaveValue('1')
    await expect(page.getByLabel('x coordinate', { exact: true })).toBeHidden()
  } finally {
    await user.remove()
  }
})

test('a leader sees who left the alliance and marks one as handled, and a member is not shown it', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const { groupId } = await user.joinGroup(context, 'admin')
    const account = await user.db.query(
      "insert into accounts (group_id, travian_player_id, name) values ($1, 8, 'Another Player') returning id",
      [groupId],
    )
    await user.db.query(
      'insert into account_users (group_id, account_id, user_id) values ($1, $2, $3)',
      [groupId, account.rows[0].id, user.id],
    )
    await user.db.query(
      `insert into alliance_departures
         (group_id, travian_player_id, player_name, joined_alliance_tag, gone_from_map, seen_at)
       values ($1, 8, 'Another Player', 'GATE', false, now() - interval '200 minutes'),
              ($1, 9, 'Deleted Player', null, true, now() - interval '200 minutes'),
              ($1, 10, 'Lone Player', null, false, now() - interval '200 minutes')`,
      [groupId],
    )
    await user.signIn(context)

    await page.goto(WEB_URL)
    const left = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Left the alliance' }) })
      .getByRole('listitem')
    await expect(left).toHaveCount(3)
    await expect(left.nth(0)).toContainText('Another Player')
    await expect(left.nth(0)).toContainText(`Now in GATE, seen 3 h ago. In Testudo as ${user.username}`)
    await expect(left.nth(1)).toContainText('Deleted Player')
    await expect(left.nth(1)).toContainText('Gone from the map, seen 3 h ago')
    await expect(left.nth(2)).toContainText('Now in no alliance')

    await left.nth(0).getByRole('button', { name: 'Handled' }).click()
    await expect(left).toHaveCount(2)
    await expect(left.nth(0)).toContainText('Deleted Player')
    await page.reload()
    await expect(left).toHaveCount(2)

    // The same group, as a plain member of it sees it.
    await user.db.query("update memberships set role = 'member' where user_id = $1", [user.id])
    await context.unroute('**/api/groups')
    await context.route('**/api/groups', (route) =>
      route.fulfill({
        json: {
          groups: [{ id: groupId, name: 'Sample Group', gameworld: 'a gameworld', role: 'member' }],
          conflicts: [],
        },
      }),
    )
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Active def calls' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Left the alliance' })).toBeHidden()
  } finally {
    await user.remove()
  }
})
