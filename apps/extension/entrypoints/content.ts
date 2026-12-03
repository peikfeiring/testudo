import { gameworldFromUrl } from '@testudo/parsers'

export default defineContentScript({
  matches: ['*://*.travian.com/*'],
  main() {
    const gameworld = gameworldFromUrl(location.href)
    if (gameworld) void browser.storage.local.set({ lastSeen: { gameworld, at: Date.now() } })
  },
})
