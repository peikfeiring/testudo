import { useEffect, useState } from 'react'

type BackendState = 'checking' | 'reachable' | 'unreachable'

export function App() {
  const [backend, setBackend] = useState<BackendState>('checking')

  useEffect(() => {
    fetch('/api/health')
      .then((res) => setBackend(res.ok ? 'reachable' : 'unreachable'))
      .catch(() => setBackend('unreachable'))
  }, [])

  return (
    <main>
      <h1>Testudo</h1>
      <p>Backend: {backend}</p>
    </main>
  )
}
