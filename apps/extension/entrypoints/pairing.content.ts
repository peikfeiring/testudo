import type { ExtensionMessage, WebMessage } from '@testudo/protocol'
import { webUrl } from '../utils/config.ts'
import type { Stored } from '../utils/storage.ts'

export default defineContentScript({
  matches: [`${webUrl}/*`],
  async main() {
    window.addEventListener('message', async (event) => {
      if (event.source !== window || event.origin !== location.origin) return
      if (event.data?.from !== 'testudo-web') return
      const { token } = event.data as WebMessage
      if (token) await browser.storage.local.set({ token })
      await announce()
    })
    await announce()
  },
})

async function announce() {
  const message: ExtensionMessage = { from: 'testudo-extension', paired: await isPaired() }
  window.postMessage(message, location.origin)
}

async function isPaired() {
  const { token } = await browser.storage.local.get<Stored>('token')
  if (!token) return false
  const res = await fetch('/api/extension/status', {
    headers: { authorization: `Bearer ${token}` },
  })
  if (res.status === 401) await browser.storage.local.remove('token')
  return res.ok
}
