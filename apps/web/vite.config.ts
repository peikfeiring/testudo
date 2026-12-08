import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // Stamps parser failure reports, so the owner sees which build of the parsers failed.
  define: { __BUILD_DAY__: JSON.stringify(new Date().toISOString().slice(0, 10)) },
  server: {
    proxy: { '/api': 'http://localhost:3000' },
  },
})
