import { expect, test } from '@playwright/test'
import {
  createSignedInUser,
  extensionId,
  launchWithExtension,
  testudoExtension,
  WEB_URL,
} from './harness.ts'

test('a signed-in member of a group with the extension installed sees it connect', async () => {
  const user = await createSignedInUser()
  const context = await launchWithExtension(testudoExtension)
  try {
    await user.signIn(context)
    await user.joinGroup(context)
    const page = await context.newPage()
    await page.goto(WEB_URL)
    await expect(page.getByText('Extension: connected')).toBeVisible()

    await page.goto(`chrome-extension://${extensionId(testudoExtension)}/popup.html`)
    await expect(page.getByText(`Connected as ${user.username}`)).toBeVisible()
  } finally {
    await context.close()
    await user.remove()
  }
})

test('a member disconnects their extensions, and the one in this browser stays so until the page is opened again', async () => {
  const user = await createSignedInUser()
  const context = await launchWithExtension(testudoExtension)
  try {
    await user.signIn(context)
    await user.joinGroup(context)
    const page = await context.newPage()
    await page.goto(WEB_URL)
    await expect(page.getByText('Extension: connected')).toBeVisible()

    await page.getByRole('button', { name: 'Disconnect extensions' }).click()
    await expect(page.getByText('Extension: not connected')).toBeVisible()
    const tokens = await user.db.query('select 1 from extension_tokens where user_id = $1', [user.id])
    expect(tokens.rows).toEqual([])

    await page.reload()
    await expect(page.getByText('Extension: connected')).toBeVisible()
  } finally {
    await context.close()
    await user.remove()
  }
})

test('somebody who is in no group gets no token for the extension', async () => {
  const user = await createSignedInUser()
  const context = await launchWithExtension(testudoExtension)
  try {
    await user.signIn(context)
    await context.route('**/api/groups', (route) =>
      route.fulfill({ json: { groups: [], conflicts: [] } }),
    )
    const page = await context.newPage()
    await page.goto(WEB_URL)
    await expect(page.getByText('Extension: waits for a group')).toBeVisible()

    await page.goto(`chrome-extension://${extensionId(testudoExtension)}/popup.html`)
    await expect(page.getByText('Not connected.')).toBeVisible()
    const tokens = await user.db.query('select 1 from extension_tokens where user_id = $1', [user.id])
    expect(tokens.rows).toEqual([])
  } finally {
    await context.close()
    await user.remove()
  }
})
