import { gameworldFromUrl, parseOutgoingReinforcements, parseOwnPlayer } from '@testudo/parsers'
import type { Capture, Parser } from '@testudo/protocol'
import type { PageMessage } from '../utils/messages.ts'

export default defineContentScript({
  matches: ['*://*.travian.com/*'],
  main() {
    const gameworld = gameworldFromUrl(location.href)
    if (!gameworld) return
    const send = (message: PageMessage) => void browser.runtime.sendMessage(message)
    const page = location.pathname
    // A game update a parser does not understand must not show in the game page.
    // Only the error's name is reported: its message can quote the page.
    const read = <T>(parser: Parser, parse: () => T) => {
      try {
        return parse()
      } catch (error) {
        const name = error instanceof Error ? error.name : 'Error'
        send({ failure: { gameworld: gameworld.host, parser, page, error: name } })
        return null
      }
    }

    const ownPlayer = read('ownPlayer', () => parseOwnPlayer(document))
    if (!ownPlayer) return
    const capture: Capture = { gameworld: gameworld.host, ownPlayer }
    // What one parser cannot read does not keep back what the other did.
    const reinforcements = read('outgoingReinforcements', () => parseOutgoingReinforcements(document))
    if (reinforcements?.length) capture.reinforcements = reinforcements
    send({ capture, page })
  },
})
