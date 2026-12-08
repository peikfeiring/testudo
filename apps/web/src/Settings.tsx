import type { ParserFailureReport } from '@testudo/protocol'
import { useCallback, useEffect, useState } from 'react'
import { span } from './readiness.ts'
import { Link } from './route.tsx'

type User = { id: number; discordUsername: string; canCreateGroups: boolean }

const loadUsers = (query = '', signal?: AbortSignal): Promise<User[]> =>
  fetch(`/api/admin/users${query}`, { signal }).then((res) => (res.ok ? res.json() : []))

// The owner's page. onChanged tells the rest of the app that somebody's right
// changed, which may be the owner's own.
export function Settings({ onChanged }: { onChanged: () => void }) {
  const [allowed, setAllowed] = useState<User[] | null>(null)
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<User[] | null>(null)
  const [failures, setFailures] = useState<ParserFailureReport[] | null>(null)

  const loadAllowed = useCallback(() => loadUsers().then(setAllowed), [])
  useEffect(() => void loadAllowed(), [loadAllowed])
  useEffect(() => {
    void fetch('/api/admin/parser-failures')
      .then((res) => (res.ok ? res.json() : []))
      .then(setFailures)
  }, [])

  const name = search.trim()
  useEffect(() => {
    setFound(null)
    if (!name) return
    const lookup = new AbortController()
    loadUsers(`?search=${encodeURIComponent(name)}`, lookup.signal)
      .then(setFound)
      .catch(() => {})
    return () => lookup.abort()
  }, [name])

  async function setRight(user: User, canCreateGroups: boolean) {
    const res = await fetch(`/api/admin/users/${user.id}/can-create-groups`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ allowed: canCreateGroups }),
    })
    if (!res.ok) return
    setFound((users) => users?.map((u) => (u.id === user.id ? { ...u, canCreateGroups } : u)) ?? null)
    await loadAllowed()
    onChanged()
  }

  return (
    <>
      <header className="page-head">
        <Link className="back" to="/">
          Dashboard
        </Link>
        <h1 className="headline">Settings</h1>
        <p className="lede">Only you, the owner of this Testudo, can open this page.</p>
      </header>

      <section className="section">
        <h2 className="section-title">Who may create groups</h2>
        <p className="section-hint">
          They can add the bot to any Discord server they manage and create groups there. A group
          keeps working when you remove its creator from this list.
        </p>
        <div className="card">
          {allowed?.length === 0 ? (
            <p className="empty">Nobody yet. Find a person below to allow them.</p>
          ) : (
            <ul className="rows">
              {allowed?.map((user) => (
                <li key={user.id} className="row">
                  <span className="row-name row-grow">{user.discordUsername}</span>
                  <button
                    className="button-quiet button-small"
                    onClick={() => void setRight(user, false)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Allow someone</h2>
        <div className="card">
          <div className="card-body">
            <label className="field field-last">
              <span className="field-label">Find a person</span>
              <input
                type="search"
                placeholder="Discord name"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <span className="field-hint">
                A person can be found once they have signed in to Testudo with Discord.
              </span>
            </label>
          </div>
          {found && (
            <div className="card-results" aria-live="polite">
              {found.length === 0 ? (
                <p className="empty">Nobody with “{name}” in their name has signed in.</p>
              ) : (
                <ul className="rows">
                  {found.map((user) => (
                    <li key={user.id} className="row">
                      <span className="row-name row-grow">{user.discordUsername}</span>
                      {user.canCreateGroups ? (
                        <span className="tag">May create groups</span>
                      ) : (
                        <button
                          className="button button-small"
                          onClick={() => void setRight(user, true)}
                        >
                          Allow
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Parser failures</h2>
        <p className="section-hint">
          Pasted game pages that could not be read, which is what a Travian update that changes a
          page looks like. A report names the kind of page and carries nothing from it.
        </p>
        <div className="card">
          {failures?.length === 0 ? (
            <p className="empty">No parser has failed.</p>
          ) : (
            <ul className="rows">
              {failures?.map((failure) => (
                <li
                  key={[failure.gameworld, failure.parser, failure.page, failure.error, failure.version].join(' ')}
                  className="row"
                >
                  <span className="row-name">
                    {failure.parser} on {failure.page}
                  </span>
                  <span className="row-meta">
                    {failure.error} · build {failure.version} · {failure.gameworld}
                  </span>
                  <span className="row-meta row-end">
                    {failure.count === 1 ? 'once' : `${failure.count.toLocaleString('en')} times`},
                    last {span(Date.now() - Date.parse(failure.lastSeenAt))} ago
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  )
}
