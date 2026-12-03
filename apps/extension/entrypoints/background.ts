import type { Capture, IngestResult } from '@testudo/protocol'
import { backendUrl } from '../utils/config.ts'
import type { Stored } from '../utils/storage.ts'

// Sending happens here and not in the content script, so that the request to the
// backend is made by the extension itself and not from inside the game page.
export default defineBackground(() => {
  browser.runtime.onMessage.addListener((capture: Capture) => {
    void send(capture)
  })
})

async function send(capture: Capture) {
  const { token } = await browser.storage.local.get<Stored>('token')
  if (!token) return
  const res = await fetch(`${backendUrl}/api/ingest`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(capture),
  })
  if (res.status === 401) await browser.storage.local.remove('token')
  if (!res.ok) return
  const result: IngestResult = await res.json()
  const lastSync: Stored['lastSync'] = {
    at: Date.now(),
    gameworld: capture.gameworld,
    account: capture.ownPlayer.name,
    result,
  }
  await browser.storage.local.set({ lastSync })
}
