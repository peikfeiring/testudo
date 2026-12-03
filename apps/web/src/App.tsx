import type { ExtensionMessage, WebMessage } from '@testudo/protocol'
import { useEffect, useRef, useState } from 'react'
import { Groups } from './Groups.tsx'
import { Owner } from './Owner.tsx'

type User = { id: number; discordUsername: string; canCreateGroups: boolean; isOwner: boolean }

const sendToExtension = (message: WebMessage) => window.postMessage(message, location.origin)

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [extensionConnected, setExtensionConnected] = useState(false)
  const pairingStarted = useRef(false)

  useEffect(() => {
    fetch('/api/me')
      .then((res) => (res.ok ? res.json() : null))
      .then(setUser)
      .catch(() => setUser(null))
  }, [])

  useEffect(() => {
    if (!user) return
    async function onMessage(event: MessageEvent) {
      if (event.source !== window || event.data?.from !== 'testudo-extension') return
      const { paired } = event.data as ExtensionMessage
      setExtensionConnected(paired)
      if (paired || pairingStarted.current) return
      pairingStarted.current = true
      const res = await fetch('/api/extension/pair', { method: 'POST' })
      if (res.ok) sendToExtension({ from: 'testudo-web', token: (await res.json()).token })
    }
    window.addEventListener('message', onMessage)
    sendToExtension({ from: 'testudo-web' })
    return () => window.removeEventListener('message', onMessage)
  }, [user])

  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST' })
    setUser(null)
  }

  return (
    <main>
      <h1>Testudo</h1>
      {user === null && <a href="/api/auth/discord">Sign in with Discord</a>}
      {user && (
        <>
          <p>
            Signed in as {user.discordUsername} <button onClick={signOut}>Sign out</button>
          </p>
          <p>Extension: {extensionConnected ? 'connected' : 'not connected'}</p>
          <Groups canCreate={user.canCreateGroups} />
          {user.isOwner && <Owner />}
        </>
      )}
    </main>
  )
}
