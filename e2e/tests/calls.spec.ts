import { expect, test } from '@playwright/test'
import { createSignedInUser, WEB_URL } from './harness.ts'

test('a member calls for defense for their own village, logs the troops they sent and cancels the call', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const { host, worldId, groupId } = await user.joinGroup(context)
    await user.db.query(
      `insert into map_villages (gameworld_id, x, y, name, travian_player_id, player_name, population)
       values ($1, 12, -34, 'Sample Village', 7, 'Sample Player', 50)`,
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
       values ($1, $2, 1, 'Sample Village', 12, -34), ($1, $2, 2, 'Second Village', 13, -35)`,
      [groupId, account.rows[0].id],
    )
    await user.signIn(context)

    await page.goto(WEB_URL)
    await expect(page.getByRole('heading', { name: 'Sample Group' })).toBeVisible()
    await expect(page.getByText(`${host} · Member`)).toBeVisible()
    await expect(page.getByText('No village is calling for defense right now.')).toBeVisible()
    await page.getByRole('link', { name: 'Call for defense' }).click()

    // The dropdown's own label takes in its options, one of which reads "by coordinates".
    const x = page.getByLabel('x coordinate', { exact: true })
    const y = page.getByLabel('y coordinate', { exact: true })
    const target = page.getByLabel('Attacked village')
    await expect(target).toHaveValue('')
    await expect(x).toBeHidden()
    await target.selectOption({ label: 'Another village, by coordinates' })
    await x.fill('12')
    await y.fill('-34')
    await expect(page.getByText('Sample Village, a village of Sample Player.')).toBeVisible()
    await target.selectOption({ label: 'Sample Village (12|-34)' })
    await expect(x).toBeHidden()
    await page.getByLabel('Lands in').fill('1:00:00')
    await page.getByLabel('Defense needed').fill('1000')
    await page.getByLabel('Note').fill('Two rams')
    await page.getByRole('button', { name: 'Call for defense' }).click()

    await expect(page.getByRole('heading', { name: 'Sample Village' })).toBeVisible()
    await expect(page.getByText(/Lands in 0:59:\d\d/)).toBeVisible()
    await expect(page.getByText('0 of 1,000 sent')).toBeVisible()
    await expect(page.getByText('Two rams')).toBeVisible()
    await expect(page.getByText('No answer yet')).toBeVisible()

    // What pressing "I'm sending" on the call's Discord message stores.
    await user.db.query(
      `insert into pledges (group_id, def_call_id, user_id, response)
       select group_id, id, $2, 'sending' from def_calls where group_id = $1`,
      [groupId, user.id],
    )
    await page.reload()
    await expect(page.getByText('1 sending')).toBeVisible()
    await expect(page.getByText('No answer yet')).toBeHidden()

    await page.getByLabel('Troops you sent').fill('400')
    await page.getByRole('button', { name: 'Log sent troops' }).click()
    await expect(page.getByText('400 of 1,000 sent, 400 unverified')).toBeVisible()

    await page.getByRole('link', { name: 'Dashboard' }).click()
    const row = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Active def calls' }) })
      .getByRole('link', { name: /Sample Village \(12\|-34\)/ })
    await expect(row).toContainText('400 of 1,000 sent')
    await expect(row).toContainText('1 sending')
    // The head of the dashboard counts down to the call that lands first, and leads to it.
    const next = page.getByRole('link', { name: /Next landing/ })
    await expect(next).toContainText(/0:5\d:\d\d/)
    await expect(next).toContainText('Sample Village (12|-34)')
    await next.click()

    await page.getByRole('button', { name: 'Remove' }).click()
    await expect(page.getByText('0 of 1,000 sent')).toBeVisible()

    page.on('dialog', (dialog) => void dialog.accept())
    await page.getByRole('button', { name: 'Cancel call' }).click()
    await expect(page.getByText('Cancelled')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Log sent troops' })).toBeHidden()
  } finally {
    await user.remove()
  }
})
