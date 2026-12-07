import { backendUrl, webUrl } from '../../utils/config.ts'
import { SEND_PAGE, type Outcome, type PageMessage } from '../../utils/messages.ts'
import type { Stored } from '../../utils/storage.ts'

const { token } = await browser.storage.local.get<Stored>('token')

const connection = document.getElementById('connection')!
const sendButton = document.getElementById('send') as HTMLButtonElement
const outcome = document.getElementById('outcome')!
sendButton.addEventListener('click', async () => {
  sendButton.disabled = true
  outcome.textContent = 'Sending'
  outcome.textContent = await sendPage()
  await showLastSync()
  sendButton.disabled = false
})

const user = token && (await connectedUser(token))
if (user) {
  connection.textContent = `Connected as ${user.discordUsername}`
  sendButton.hidden = false
} else {
  const link = document.createElement('a')
  link.href = webUrl
  link.target = '_blank'
  link.textContent = 'Sign in to Testudo'
  connection.replaceChildren('Not connected. ', link)
}
await showLastSync()

// Reads the game page in the tab the player is looking at and sends what it holds.
// This press is the only thing that makes the extension read a game page.
async function sendPage() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
  const read: PageMessage[] | undefined = await browser.tabs
    .sendMessage(tab!.id!, SEND_PAGE)
    .catch(() => undefined)
  if (!read) {
    return 'Testudo cannot read this tab. Open a Travian game page, or reload the one that is open, and send again.'
  }
  if (read.length === 0) return 'There is no account on this page. Log in to the game and send again.'
  let capture: Outcome | undefined
  for (const message of read) {
    const outcome: Outcome = await browser.runtime.sendMessage(message)
    if ('capture' in message) capture = outcome
  }
  if (capture === 'failed') {
    return 'The page was not sent. Check that Testudo is connected and send again.'
  }
  if (capture !== 'sent') return 'Testudo could not read this page. The problem was reported.'
  return read.length > 1
    ? 'Sent, but part of the page could not be read. The problem was reported.'
    : 'Sent'
}

async function showLastSync() {
  const { lastSync } = await browser.storage.local.get<Stored>('lastSync')
  if (!lastSync) return
  const { result, account, gameworld } = lastSync
  const time = new Date(lastSync.at).toLocaleTimeString()
  document.getElementById('last-sync')!.textContent = result.synced
    ? `Last sync: ${account} on ${gameworld} to ${result.group}, at ${time}`
    : result.reason === 'no_group'
      ? `${account} on ${gameworld} is not synced. You are not in a group on this gameworld.`
      : `${account} on ${gameworld} is not synced yet. New accounts can take a day to appear.`
}

async function connectedUser(token: string): Promise<{ discordUsername: string } | null> {
  const res = await fetch(`${backendUrl}/api/extension/status`, {
    headers: { authorization: `Bearer ${token}` },
  }).catch(() => null)
  return res?.ok ? res.json() : null
}
