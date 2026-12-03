import { useEffect, useState } from 'react'

type User = { id: number; discordUsername: string; canCreateGroups: boolean }

export function Owner() {
  const [users, setUsers] = useState<User[]>([])

  useEffect(() => {
    fetch('/api/admin/users')
      .then((res) => (res.ok ? res.json() : []))
      .then(setUsers)
  }, [])

  async function setAllowed(user: User, allowed: boolean) {
    const res = await fetch(`/api/admin/users/${user.id}/can-create-groups`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ allowed }),
    })
    if (!res.ok) return
    setUsers((all) => all.map((u) => (u.id === user.id ? { ...u, canCreateGroups: allowed } : u)))
  }

  return (
    <section>
      <h2>Who may create groups</h2>
      <p>Only you see this. Existing groups keep working when you take the right away.</p>
      <ul>
        {users.map((user) => (
          <li key={user.id}>
            <label>
              <input
                type="checkbox"
                checked={user.canCreateGroups}
                onChange={(event) => void setAllowed(user, event.target.checked)}
              />{' '}
              {user.discordUsername}
            </label>
          </li>
        ))}
      </ul>
    </section>
  )
}
