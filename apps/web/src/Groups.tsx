import { useEffect, useState, type FormEvent } from 'react'
import { go, Link } from './route.tsx'

export type Group = { id: number; name: string; gameworld: string; role: string }
export type Conflict = { group: string; keptGroup: string }
type Named = { id: string; name: string }

export const ROLE_LABEL: Record<string, string> = {
  admin: 'Admin',
  def_leader: 'Def leader',
  member: 'Member',
}

export function Groups({
  groups,
  conflicts,
  canCreate,
}: {
  groups: Group[]
  conflicts: Conflict[]
  canCreate: boolean
}) {
  return (
    <section className="section">
      <h2 className="section-title">Your groups</h2>
      <div className="card">
        {groups.length === 0 ? (
          <p className="empty">
            No group yet. Join your alliance's Discord server and you are added to its group.
          </p>
        ) : (
          <ul className="rows">
            {groups.map((group) => (
              <li key={group.id} className="row">
                <span className="row-name">{group.name}</span>
                <span className="row-meta">{group.gameworld}</span>
                <span className="tag">{ROLE_LABEL[group.role]}</span>
                <Link className="link" to={`/groups/${group.id}`}>
                  Dashboard
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      {conflicts.map((conflict) => (
        <p key={conflict.group} className="notice">
          You were not added to {conflict.group}, because you are already in {conflict.keptGroup}{' '}
          on the same gameworld.
        </p>
      ))}
      {canCreate && (
        <div className="section-actions">
          <Link className="button-quiet" to="/groups/new">
            Create group
          </Link>
        </div>
      )}
    </section>
  )
}

export function NewGroup({ onCreated }: { onCreated: (groupId: number) => void }) {
  return (
    <>
      <header className="page-head">
        <Link className="back" to="/">
          Dashboard
        </Link>
        <h1 className="headline">New group</h1>
      </header>
      <section className="section">
        <CreateGroup onCreated={onCreated} />
      </section>
    </>
  )
}

function CreateGroup({ onCreated }: { onCreated: (groupId: number) => void }) {
  const [guilds, setGuilds] = useState<Named[] | null>(null)
  const [inviteUrl, setInviteUrl] = useState('')
  const [guildId, setGuildId] = useState('')
  const [options, setOptions] = useState<{ channels: Named[] } | null>(null)
  const [error, setError] = useState('')

  async function loadGuilds() {
    const res = await fetch('/api/discord/guilds')
    if (!res.ok) return
    const body = await res.json()
    setGuilds(body.guilds)
    setInviteUrl(body.inviteUrl)
    setGuildId((current) => current || body.guilds[0]?.id || '')
  }
  useEffect(() => void loadGuilds(), [])

  useEffect(() => {
    setOptions(null)
    if (!guildId) return
    fetch(`/api/discord/guilds/${guildId}/options`)
      .then((res) => (res.ok ? res.json() : null))
      .then(setOptions)
  }, [guildId])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const form = Object.fromEntries(new FormData(event.currentTarget))
    const res = await fetch('/api/groups', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...form, guildId }),
    })
    const body = await res.json().catch(() => null)
    if (res.ok) return onCreated(body.id)
    setError(body?.error ?? 'The group was not created. Try again.')
  }

  if (!guilds) return null
  if (guilds.length === 0) {
    return (
      <div className="card">
        <div className="card-body">
          <p>The Testudo bot is not in a Discord server you manage yet.</p>
          <div className="form-actions">
            <a className="button" href={inviteUrl} target="_blank" rel="noreferrer">
              Add the bot to a Discord server
            </a>
            <button className="button-quiet" onClick={() => void loadGuilds()}>
              Check again
            </button>
            <button className="button-quiet" onClick={() => go('/')}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    )
  }
  return (
    <form className="card" onSubmit={submit}>
      <div className="card-body">
        <label className="field">
          <span className="field-label">Discord server</span>
          <select value={guildId} onChange={(event) => setGuildId(event.target.value)}>
            {guilds.map((guild) => (
              <option key={guild.id} value={guild.id}>
                {guild.name}
              </option>
            ))}
          </select>
          <span className="field-hint">
            Not listed?{' '}
            <a className="link" href={inviteUrl} target="_blank" rel="noreferrer">
              Add the bot to another server
            </a>
          </span>
        </label>
        <label className="field">
          <span className="field-label">Gameworld</span>
          <input name="gameworld" placeholder="ts8.x1.europe.travian.com" required />
          <span className="field-hint">The address of the Travian server your alliance plays on.</span>
        </label>
        <label className="field">
          <span className="field-label">Group name</span>
          <input name="name" required />
        </label>
        {options &&
          [
            ['defChannelId', 'Channel for def calls'],
            ['scoutChannelId', 'Channel for scout reports'],
          ].map(([name, label]) => (
            <label key={name} className="field">
              <span className="field-label">{label}</span>
              <select name={name} required>
                {options.channels.map((channel) => (
                  <option key={channel.id} value={channel.id}>
                    #{channel.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button className="button" disabled={!options}>
            Create group
          </button>
          <button className="button-quiet" type="button" onClick={() => go('/')}>
            Cancel
          </button>
        </div>
      </div>
    </form>
  )
}
