import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { createSignedInUser, WEB_URL } from './harness.ts'

test('an admin adds a role to somebody in the group', async ({ context, page }) => {
  const user = await createSignedInUser()
  let otherId: number | undefined
  try {
    const { worldId, groupId } = await user.joinGroup(context, 'admin')
    const other = await user.db.query(
      `insert into users (discord_user_id, discord_username, memberships_synced_at)
       values ($1, 'sample-member', now()) returning id`,
      [`e2e-${randomUUID()}`],
    )
    otherId = Number(other.rows[0].id)
    await user.db.query(
      "insert into memberships (group_id, gameworld_id, user_id, role) values ($1, $2, $3, 'member')",
      [groupId, worldId, otherId],
    )
    await user.signIn(context)

    await page.goto(WEB_URL)
    // The group's settings are one of its pages, beside the dashboard and the tools.
    const pages = page.getByRole('navigation', { name: 'Pages' })
    await expect(pages.getByRole('link')).toHaveText(['Dashboard', 'Troops', 'Tools', 'Group settings'])
    await pages.getByRole('link', { name: 'Group settings' }).click()
    await expect(page.getByRole('heading', { name: 'Group settings' })).toBeVisible()
    await expect(pages.getByRole('link', { name: 'Group settings' })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByText('Admin in Discord')).toBeVisible()
    await expect(page.getByText('Member in Discord')).toBeVisible()

    const role = page.getByLabel('Added role for sample-member')
    await expect(role).toHaveValue('')
    await role.selectOption({ label: 'Def leader' })
    await expect
      .poll(async () => {
        const { rows } = await user.db.query('select given_role from memberships where user_id = $1', [otherId])
        return rows[0].given_role
      })
      .toBe('def_leader')

    const defender = page.getByLabel('sample-member is a defender')
    await expect(defender).not.toBeChecked()
    await defender.check()
    await expect(defender).toBeChecked()

    await page.reload()
    await expect(role).toHaveValue('def_leader')
    await expect(defender).toBeChecked()
  } finally {
    if (otherId !== undefined) {
      await user.db.query('delete from memberships where user_id = $1', [otherId])
      await user.db.query('delete from users where id = $1', [otherId])
    }
    await user.remove()
  }
})

test('an admin sets how near a defender must be to be pinged about a def call', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const { groupId } = await user.joinGroup(context, 'admin')
    await user.signIn(context)

    await page.goto(`${WEB_URL}/groups/${groupId}/settings`)
    // The made-up group's Discord server does not exist, so there are no channels to offer.
    await expect(page.getByText('The channel cannot be changed right now')).toBeVisible()
    const distance = page.getByLabel('Ping defenders within')
    await expect(distance).toHaveValue('30')
    await distance.fill('12')
    await page.getByRole('button', { name: 'Save def calls' }).click()
    await expect(page.getByRole('status')).toHaveText('Saved')

    await page.reload()
    await expect(distance).toHaveValue('12')
  } finally {
    await user.remove()
  }
})

test('somebody who is not an admin of the group cannot open its settings', async ({ context, page }) => {
  const user = await createSignedInUser()
  try {
    const { groupId } = await user.joinGroup(context)
    await user.signIn(context)

    await page.goto(WEB_URL)
    await expect(page.getByRole('heading', { name: 'Sample Group' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Pages' }).getByRole('link')).toHaveText(['Dashboard', 'Troops', 'Tools'])

    await page.goto(`${WEB_URL}/groups/${groupId}/settings`)
    await expect(page.getByText('Only an admin of Sample Group can open this page.')).toBeVisible()
    await expect(page.getByText('Roles')).toBeHidden()
  } finally {
    await user.remove()
  }
})
