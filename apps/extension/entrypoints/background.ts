import type { Capture, IngestResult, Parser, ParserFailure } from '@testudo/protocol'
import { backendUrl } from '../utils/config.ts'
import type { Outcome, PageMessage } from '../utils/messages.ts'
import type { Stored } from '../utils/storage.ts'

// Sending happens here and not in the popup, which closes as soon as the player
// clicks anywhere else.
export default defineBackground(() => {
  browser.runtime.onMessage.addListener(
    (message: PageMessage, _sender, respond: (outcome: Outcome) => void) => {
      void ('failure' in message ? report(message.failure) : send(message.capture, message.page))
        .catch((): Outcome => 'failed')
        .then(respond)
      return true
    },
  )
})

async function post(path: string, body: unknown) {
  const { token } = await browser.storage.local.get<Stored>('token')
  if (!token) return null
  const res = await fetch(`${backendUrl}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (res.status === 401) await browser.storage.local.remove('token')
  return res
}

async function report(failure: Omit<ParserFailure, 'version'>): Promise<Outcome> {
  const version = browser.runtime.getManifest().version
  return (await post('/api/ingest/failures', { ...failure, version }))?.ok ? 'sent' : 'failed'
}

async function send(capture: Capture, page: string): Promise<Outcome> {
  const res = await post('/api/ingest', capture)
  // A parser ran, but what it read is not a capture: the page has changed under it.
  // The backend says which parser's part it could not accept.
  if (res?.status === 400) {
    const { parser }: { parser: Parser } = await res.json()
    await report({ gameworld: capture.gameworld, parser, page, error: 'malformed capture' })
    return 'unreadable'
  }
  if (!res?.ok) return 'failed'
  const result: IngestResult = await res.json()
  const lastSync: Stored['lastSync'] = {
    at: Date.now(),
    gameworld: capture.gameworld,
    account: capture.ownPlayer.name,
    result,
  }
  await browser.storage.local.set({ lastSync })
  return 'sent'
}
