import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  workers: 1,
  webServer: [
    {
      command: 'pnpm --filter @testudo/backend start',
      url: 'http://localhost:3000/api/health',
      reuseExistingServer: true,
    },
    {
      command: 'pnpm --filter @testudo/web dev',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
    },
  ],
})
