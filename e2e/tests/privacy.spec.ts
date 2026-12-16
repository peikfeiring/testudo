import { expect, test } from '@playwright/test'
import { createSignedInUser, WEB_URL } from './harness.ts'

test('anybody reads what Testudo keeps and who sees it, before signing in and after', async ({
  context,
  page,
}) => {
  await page.goto(WEB_URL)
  await expect(page.getByRole('link', { name: 'Sign in with Discord' })).toBeVisible()
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click()

  await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible()
  for (const section of [
    'What a pasted page gives',
    'What signing in gives',
    'What else is kept',
    'Who sees it',
    'Where it is kept',
    'Having it deleted',
  ]) {
    await expect(page.getByRole('heading', { name: section })).toBeVisible()
  }
  await expect(page.getByText('A page you paste is read in your browser and stays there.')).toBeVisible()

  const user = await createSignedInUser()
  try {
    await user.joinGroup(context)
    await user.signIn(context)
    await page.goto(WEB_URL)
    await expect(page.getByRole('heading', { name: 'Sample Group' })).toBeVisible()
    await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click()
    await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible()

    await page.getByRole('link', { name: 'Testudo', exact: true }).first().click()
    await expect(page.getByRole('heading', { name: 'Sample Group' })).toBeVisible()
  } finally {
    await user.remove()
  }
})
