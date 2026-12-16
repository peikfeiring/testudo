import { expect, test } from '@playwright/test'
import { createSignedInUser, WEB_URL } from './harness.ts'

test('a member asks for a village to be scouted, says they will scout it, steps back and cancels the request', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const { worldId } = await user.joinGroup(context)
    await user.db.query(
      `insert into map_villages (gameworld_id, x, y, name, travian_player_id, player_name, population)
       values ($1, 55, -66, 'Raven Rock', 9, 'Sample Enemy', 300)`,
      [worldId],
    )
    await user.signIn(context)

    await page.goto(WEB_URL)
    await expect(page.getByText('Nobody is asking for a village to be scouted.')).toBeVisible()
    await page.getByRole('link', { name: 'Request scouting' }).click()

    await page.getByLabel('x coordinate').fill('55')
    await page.getByLabel('y coordinate').fill('-66')
    await expect(page.getByText('Raven Rock, a village of Sample Enemy.')).toBeVisible()
    await page.getByLabel('Note').fill('Before the weekend')
    // What to scout has to be chosen: nothing is picked for the member.
    await page.getByRole('button', { name: 'Request scouting' }).click()
    await expect(page.getByRole('heading', { name: 'Request scouting' })).toBeVisible()
    await page.getByLabel('What to scout').selectOption({ label: 'Troops and defenses' })
    await page.getByRole('button', { name: 'Request scouting' }).click()

    const row = page.getByRole('listitem').filter({ hasText: 'Raven Rock (55|-66)' })
    await expect(row).toContainText('Troops and defenses. Sample Enemy')
    await expect(row).toContainText(`Asked by ${user.username}`)
    await expect(row).toContainText('Before the weekend')

    await row.getByRole('button', { name: "I'll scout it" }).click()
    await expect(row.getByText('You are scouting')).toBeVisible()
    await expect(row.getByRole('button', { name: "I'll scout it" })).toBeHidden()

    await row.getByRole('button', { name: 'Step back' }).click()
    await expect(row.getByRole('button', { name: "I'll scout it" })).toBeVisible()

    page.on('dialog', (dialog) => void dialog.accept())
    await row.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByText('Nobody is asking for a village to be scouted.')).toBeVisible()
  } finally {
    await user.remove()
  }
})

test('a village that already has a request cannot be asked for the same again', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const { groupId } = await user.joinGroup(context)
    await user.db.query(
      `insert into scout_requests (group_id, target_x, target_y, kind, requested_by_user_id)
       values ($1, 7, 8, 'resources', $2)`,
      [groupId, user.id],
    )
    await user.signIn(context)

    await page.goto(`${WEB_URL}/groups/${groupId}/scout`)
    await page.getByLabel('x coordinate').fill('7')
    await page.getByLabel('y coordinate').fill('8')
    await page.getByLabel('What to scout').selectOption({ label: 'Troops and resources' })
    await page.getByRole('button', { name: 'Request scouting' }).click()

    await expect(page.getByRole('alert')).toContainText(
      'That village already has a scouting request for that.',
    )

    await page.getByLabel('What to scout').selectOption({ label: 'Troops and defenses' })
    await page.getByRole('button', { name: 'Request scouting' }).click()
    const rows = page.getByRole('listitem').filter({ hasText: '(7|8)' })
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(1)).toContainText('Troops and defenses.')
  } finally {
    await user.remove()
  }
})
