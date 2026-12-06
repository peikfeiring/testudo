import type { Capture, IngestResult, Parser, ParserFailure } from '@testudo/protocol'
import { backendUrl } from '../utils/config.ts'
import type { PageMessage } from '../utils/messages.ts'
import type { Stored } from '../utils/storage.ts'

// Sending happens here and not in the content script, so that the request to the
// backend is made by the extension itself and not from inside the game page.
export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message: PageMessage) => {
    void ('failure' in message ? report(message.failure) : send(message.capture, message.page))
  })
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

const report = (failure: Omit<ParserFailure, 'version'>) =>
  post('/api/ingest/failures', { ...failure, version: browser.runtime.getManifest().version })

async function send(capture: Capture, page: string) {
  const res = await post('/api/ingest', capture)
  // A parser ran, but what it read is not a capture: the page has changed under it.
  // The backend says which parser's part it could not accept.
  if (res?.status === 400) {
    const { parser }: { parser: Parser } = await res.json()
    await report({ gameworld: capture.gameworld, parser, page, error: 'malformed capture' })
  }
  if (!res?.ok) return
  const result: IngestResult = await res.json()
  const lastSync: Stored['lastSync'] = {
    at: Date.now(),
    gameworld: capture.gameworld,
    account: capture.ownPlayer.name,
    result,
  }
  await browser.storage.local.set({ lastSync })
}
