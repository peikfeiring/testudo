import { defineConfig } from 'wxt'

const backendUrl = process.env.WXT_BACKEND_URL ?? 'http://localhost:3000'

export default defineConfig({
  // WXT's dev server defaults to port 3000, which is the backend's.
  dev: { server: { port: 3001 } },
  manifest: {
    name: 'Testudo',
    permissions: ['storage'],
    host_permissions: [`${backendUrl}/*`],
  },
})
