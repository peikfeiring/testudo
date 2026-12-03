import { gameworldFromUrl, parseOwnPlayer } from '@testudo/parsers'

export default defineContentScript({
  matches: ['*://*.travian.com/*'],
  main() {
    const gameworld = gameworldFromUrl(location.href)
    if (!gameworld) return
    const account = parseOwnPlayer(document)?.name ?? null
    void browser.storage.local.set({ lastSeen: { gameworld, account, at: Date.now() } })
  },
})
