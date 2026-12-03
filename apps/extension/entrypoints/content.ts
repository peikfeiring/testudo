import { gameworldFromUrl, parseOwnPlayer } from '@testudo/parsers'
import type { PageMessage } from '../utils/messages.ts'

export default defineContentScript({
  matches: ['*://*.travian.com/*'],
  main() {
    const gameworld = gameworldFromUrl(location.href)
    if (!gameworld) return
    const send = (message: PageMessage) => void browser.runtime.sendMessage(message)
    const page = location.pathname
    try {
      const ownPlayer = parseOwnPlayer(document)
      if (ownPlayer) send({ capture: { gameworld: gameworld.host, ownPlayer }, page })
    } catch (error) {
      // A game update the parser does not understand must not show in the game page.
      // Only the error's name is reported: its message can quote the page.
      send({
        failure: {
          gameworld: gameworld.host,
          parser: 'ownPlayer',
          page,
          error: error instanceof Error ? error.name : 'Error',
        },
      })
    }
  },
})
