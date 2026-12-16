import { expect, test } from '@playwright/test'
import { createSignedInUser, WEB_URL } from './harness.ts'

test('a member of one group sees its name once, and a member of two chooses between them', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const first = await user.joinGroup(context)
    await user.signIn(context)

    await page.goto(WEB_URL)
    // The dashboard names the group and its gameworld, so the header does not.
    await expect(page.getByRole('heading', { name: 'Sample Group' })).toBeVisible()
    await expect(page.getByText('Sample Group')).toHaveCount(1)
    await expect(page.getByText(first.host)).toHaveCount(1)
    await expect(page.getByRole('combobox', { name: 'Group' })).toBeHidden()

    const second = await user.joinGroup(context)
    await context.unroute('**/api/groups')
    await context.route('**/api/groups', (route) =>
      route.fulfill({
        json: {
          groups: [
            { id: first.groupId, name: 'Sample Group', gameworld: first.host, role: 'member' },
            { id: second.groupId, name: 'Other Group', gameworld: second.host, role: 'member' },
          ],
          conflicts: [],
        },
      }),
    )
    await page.reload()
    const chooser = page.getByRole('combobox', { name: 'Group' })
    await expect(chooser).toHaveValue(String(first.groupId))
    await chooser.selectOption({ label: `Other Group · ${second.host}` })
    await expect(page.getByRole('heading', { name: 'Other Group' })).toBeVisible()
    await expect(page).toHaveURL(`${WEB_URL}/groups/${second.groupId}`)
  } finally {
    await user.remove()
  }
})

test('somebody who may create groups goes straight to creating one', async ({ context, page }) => {
  const user = await createSignedInUser()
  try {
    await context.route('**/api/discord/guilds', (route) =>
      route.fulfill({
        json: {
          guilds: [{ id: '1', name: 'Sample Server' }],
          inviteUrl: 'https://discord.example/invite',
        },
      }),
    )
    await context.route('**/api/discord/guilds/1/options', (route) =>
      route.fulfill({ json: { channels: [{ id: '2', name: 'def' }, { id: '3', name: 'scouts' }] } }),
    )
    await context.route('**/api/groups', (route) =>
      route.fulfill({ json: { groups: [], conflicts: [] } }),
    )
    await user.signIn(context)

    await page.goto(WEB_URL)
    await expect(page.getByRole('heading', { name: '1 of 2 shields locked.' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Create group' })).toBeHidden()
    await expect(page.getByRole('link', { name: 'New group' })).toBeHidden()

    await user.db.query('update users set can_create_groups = true where id = $1', [user.id])
    await page.reload()
    await page.getByRole('link', { name: 'Create group' }).click()
    await expect(page.getByRole('heading', { name: 'New group' })).toBeVisible()
    await expect(page.getByLabel('Discord server')).toHaveValue('1')
    await expect(page.getByLabel('Channel for def calls')).toHaveValue('2')
    await expect(page.getByLabel('Channel for scout reports')).toHaveValue('2')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('heading', { name: '1 of 2 shields locked.' })).toBeVisible()

    await context.unroute('**/api/groups')
    await user.joinGroup(context)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Sample Group' })).toBeVisible()

    // What is the person's own is behind their name, out of the way of the group's pages.
    const banner = page.getByRole('banner')
    const account = banner.getByRole('button', { name: user.username })
    await expect(banner.getByRole('link', { name: 'New group' })).toBeHidden()
    await expect(banner.getByRole('button', { name: 'Sign out' })).toBeHidden()
    await account.click()
    await expect(banner.getByRole('button', { name: 'Sign out' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(banner.getByRole('button', { name: 'Sign out' })).toBeHidden()
    await account.click()
    await banner.getByRole('link', { name: 'New group' }).click()
    await expect(banner.getByRole('link', { name: 'New group' })).toBeHidden()
    await expect(page.getByRole('heading', { name: 'New group' })).toBeVisible()
    await expect(page.getByLabel('Discord server')).toHaveValue('1')
  } finally {
    await user.remove()
  }
})
