import { useEffect, useState } from 'react'

type User = { id: number; discordUsername: string }

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined)

  useEffect(() => {
    fetch('/api/me')
      .then((res) => (res.ok ? res.json() : null))
      .then(setUser)
      .catch(() => setUser(null))
  }, [])

  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST' })
    setUser(null)
  }

  return (
    <main>
      <h1>Testudo</h1>
      {user === null && <a href="/api/auth/discord">Sign in with Discord</a>}
      {user && (
        <p>
          Signed in as {user.discordUsername} <button onClick={signOut}>Sign out</button>
        </p>
      )}
    </main>
  )
}
