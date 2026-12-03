import { useEffect, useState, type FormEvent } from 'react'
import { Link } from './route.tsx'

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
  onChanged,
}: {
  groups: Group[]
  conflicts: Conflict[]
  canCreate: boolean
  onChanged: (createdGroupId?: number) => void
}) {
  const [creating, setCreating] = useState(false)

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
      {canCreate && !creating && (
        <div className="section-actions">
          <button className="button-quiet" onClick={() => setCreating(true)}>
            Create group
          </button>
        </div>
      )}
      {creating && (
        <CreateGroup
          onDone={(createdGroupId) => {
            setCreating(false)
            onChanged(createdGroupId)
          }}
        />
      )}
    </section>
  )
}

function CreateGroup({ onDone }: { onDone: (createdGroupId?: number) => void }) {
  const [guilds, setGuilds] = useState<Named[] | null>(null)
  const [inviteUrl, setInviteUrl] = useState('')
  const [guildId, setGuildId] = useState('')
  const [options, setOptions] = useState<{ channels: Named[]; roles: Named[] } | null>(null)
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
    if (res.ok) return onDone(body?.id)
    setError(body?.error ?? 'The group was not created. Try again.')
  }

  if (!guilds) return null
  if (guilds.length === 0) {
    return (
      <div className="card section-actions">
        <div className="card-body">
          <h3 className="card-title">New group</h3>
          <p>The Testudo bot is not in a Discord server you manage yet.</p>
          <div className="form-actions">
            <a className="button" href={inviteUrl} target="_blank" rel="noreferrer">
              Add the bot to a Discord server
            </a>
            <button className="button-quiet" onClick={() => void loadGuilds()}>
              Check again
            </button>
            <button className="button-quiet" onClick={() => onDone()}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    )
  }
  return (
    <form className="card section-actions" onSubmit={submit}>
      <div className="card-body">
        <h3 className="card-title">New group</h3>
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
        {options && (
          <>
            <label className="field">
              <span className="field-label">Channel for def calls</span>
              <select name="defChannelId" required>
                {options.channels.map((channel) => (
                  <option key={channel.id} value={channel.id}>
                    #{channel.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Def leaders</span>
              <select name="defLeaderRoleId">
                <option value="">Everyone in the group</option>
                {options.roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
              <span className="field-hint">Def leaders can confirm and cancel anyone's def call.</span>
            </label>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button className="button" disabled={!options}>
            Create group
          </button>
          <button className="button-quiet" type="button" onClick={() => onDone()}>
            Cancel
          </button>
        </div>
      </div>
    </form>
  )
}
