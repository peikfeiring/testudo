import { gameworldFromUrl, parseOwnPlayer } from '@testudo/parsers'
import type { Capture } from '@testudo/protocol'

export default defineContentScript({
  matches: ['*://*.travian.com/*'],
  main() {
    const gameworld = gameworldFromUrl(location.href)
    const ownPlayer = gameworld && parseOwnPlayer(document)
    if (!ownPlayer) return
    const capture: Capture = { gameworld: gameworld.host, ownPlayer }
    void browser.runtime.sendMessage(capture)
  },
})
