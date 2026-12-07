import { gameworldFromUrl, parseOutgoingReinforcements, parseOwnPlayer } from '@testudo/parsers'
import type { Capture, Parser } from '@testudo/protocol'
import { SEND_PAGE, type PageMessage } from '../utils/messages.ts'

export default defineContentScript({
  matches: ['*://*.travian.com/*'],
  main() {
    const gameworld = gameworldFromUrl(location.href)
    if (!gameworld) return
    // Travian forbids collecting from the game automatically. The page is read when
    // the player presses Send in the popup, once per press, and never by itself.
    browser.runtime.onMessage.addListener(
      (message: unknown, _sender, respond: (read: PageMessage[]) => void) => {
        if (message === SEND_PAGE) respond(readPage(gameworld.host))
      },
    )
  },
})

function readPage(gameworld: string) {
  const messages: PageMessage[] = []
  const page = location.pathname
  // A game update a parser does not understand must not show in the game page.
  // Only the error's name is reported: its message can quote the page.
  const read = <T>(parser: Parser, parse: () => T) => {
    try {
      return parse()
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error'
      messages.push({ failure: { gameworld, parser, page, error: name } })
      return null
    }
  }

  const ownPlayer = read('ownPlayer', () => parseOwnPlayer(document))
  if (!ownPlayer) return messages
  const capture: Capture = { gameworld, ownPlayer }
  // What one parser cannot read does not keep back what the other did.
  const reinforcements = read('outgoingReinforcements', () => parseOutgoingReinforcements(document))
  if (reinforcements?.length) capture.reinforcements = reinforcements
  messages.push({ capture, page })
  return messages
}
