import type { Gameworld } from '@testudo/parsers'

const backendUrl = import.meta.env.WXT_BACKEND_URL ?? 'http://localhost:3000'

const backend = document.getElementById('backend')!
fetch(`${backendUrl}/api/health`)
  .then((res) => (backend.textContent = `Backend: ${res.ok ? 'reachable' : 'unreachable'}`))
  .catch(() => (backend.textContent = 'Backend: unreachable'))

const { lastSeen } = await browser.storage.local.get<{
  lastSeen?: { gameworld: Gameworld; at: number }
}>('lastSeen')
if (lastSeen) {
  document.getElementById('last-seen')!.textContent =
    `Last game page: ${lastSeen.gameworld.host} at ${new Date(lastSeen.at).toLocaleTimeString()}`
}
