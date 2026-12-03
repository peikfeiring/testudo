import { expect, test } from '@playwright/test'
import {
  createSignedInUser,
  extensionId,
  launchWithExtension,
  testudoExtension,
  WEB_URL,
} from './harness.ts'

test('a signed-in member with the extension installed sees it connect', async () => {
  const user = await createSignedInUser()
  const context = await launchWithExtension(testudoExtension)
  try {
    await user.signIn(context)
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
