import { backendUrl, webUrl } from '../../utils/config.ts'
import type { Stored } from '../../utils/storage.ts'

const { token, lastSync } = await browser.storage.local.get<Stored>(['token', 'lastSync'])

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

if (lastSync) {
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
