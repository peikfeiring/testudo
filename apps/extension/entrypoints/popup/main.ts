import type { Gameworld } from '@testudo/parsers'
import { backendUrl, webUrl } from '../../utils/config.ts'

const { token, lastSeen } = await browser.storage.local.get<{
  token?: string
  lastSeen?: { gameworld: Gameworld; account: string | null; at: number }
}>(['token', 'lastSeen'])

const connection = document.getElementById('connection')!
const user = token && (await connectedUser(token))
if (user) {
  connection.textContent = `Connected as ${user.discordUsername}`
} else {
  const link = document.createElement('a')
  link.href = webUrl
  link.target = '_blank'
  link.textContent = 'Sign in to Testudo'
  connection.replaceChildren('Not connected. ', link)
}

if (lastSeen) {
  const where = lastSeen.account
    ? `${lastSeen.account} on ${lastSeen.gameworld.host}`
    : lastSeen.gameworld.host
  document.getElementById('last-seen')!.textContent =
    `Last game page: ${where} at ${new Date(lastSeen.at).toLocaleTimeString()}`
}

async function connectedUser(token: string): Promise<{ discordUsername: string } | null> {
  const res = await fetch(`${backendUrl}/api/extension/status`, {
    headers: { authorization: `Bearer ${token}` },
  }).catch(() => null)
  return res?.ok ? res.json() : null
}
