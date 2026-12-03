import { defineConfig } from 'vitest/config'

// Tests write and delete freely, so they get their own database next to the real one.
const url = new URL(process.env.DATABASE_URL!)
url.pathname += '_test'
process.env.DATABASE_URL = url.toString()

export default defineConfig({
  test: {
    globalSetup: './src/test/create-database.ts',
    env: { DATABASE_URL: url.toString(), OWNER_DISCORD_USER_ID: 'owner-in-tests' },
  },
})
