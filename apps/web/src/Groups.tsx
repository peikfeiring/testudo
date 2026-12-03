import { useEffect, useState, type FormEvent } from 'react'

type Group = { id: number; name: string; gameworld: string; role: string }
type Conflict = { group: string; keptGroup: string }
type Named = { id: string; name: string }

const ROLE_LABEL: Record<string, string> = {
  admin: 'Admin',
  def_leader: 'Def leader',
  member: 'Member',
}

export function Groups({ canCreate }: { canCreate: boolean }) {
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [conflicts, setConflicts] = useState<Conflict[]>([])
  const [creating, setCreating] = useState(false)

  async function load() {
    const res = await fetch('/api/groups')
    if (!res.ok) return
    const body = await res.json()
    setGroups(body.groups)
    setConflicts(body.conflicts)
  }
  useEffect(() => void load(), [])

  if (!groups) return null
  return (
    <section>
      <h2>Your groups</h2>
      {groups.length === 0 && (
        <p>
          You are not in a group yet. Join your alliance's Discord server and you are added to its
          group.
        </p>
      )}
      <ul>
        {groups.map((group) => (
          <li key={group.id}>
            {group.name} on {group.gameworld} ({ROLE_LABEL[group.role]})
          </li>
        ))}
      </ul>
      {conflicts.map((conflict) => (
        <p key={conflict.group}>
          You were not added to {conflict.group}, because you are already in {conflict.keptGroup}{' '}
          on the same gameworld.
        </p>
      ))}
      {canCreate && !creating && <button onClick={() => setCreating(true)}>Create group</button>}
      {creating && (
        <CreateGroup
          onDone={() => {
            setCreating(false)
            void load()
          }}
        />
      )}
    </section>
  )
}

function CreateGroup({ onDone }: { onDone: () => void }) {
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
    if (res.ok) return onDone()
    const body = await res.json().catch(() => null)
    setError(body?.error ?? 'Something went wrong. Please try again.')
  }

  if (!guilds) return null
  if (guilds.length === 0) {
    return (
      <div>
        <p>Testudo's bot is not yet in a Discord server that you manage.</p>
        <p>
          <a href={inviteUrl} target="_blank" rel="noreferrer">
            Add the bot to your Discord server
          </a>
        </p>
        <button onClick={() => void loadGuilds()}>I have added it</button>
      </div>
    )
  }
  return (
    <form onSubmit={submit}>
      <h3>Create group</h3>
      <p>
        <label>
          Discord server{' '}
          <select value={guildId} onChange={(event) => setGuildId(event.target.value)}>
            {guilds.map((guild) => (
              <option key={guild.id} value={guild.id}>
                {guild.name}
              </option>
            ))}
          </select>
        </label>{' '}
        <a href={inviteUrl} target="_blank" rel="noreferrer">
          Add the bot to another server
        </a>
      </p>
      <p>
        <label>
          Gameworld <input name="gameworld" placeholder="ts8.x1.europe.travian.com" required />
        </label>
      </p>
      <p>
        <label>
          Group name <input name="name" required />
        </label>
      </p>
      {options && (
        <>
          <p>
            <label>
              Channel for def calls{' '}
              <select name="defChannelId" required>
                {options.channels.map((channel) => (
                  <option key={channel.id} value={channel.id}>
                    #{channel.name}
                  </option>
                ))}
              </select>
            </label>
          </p>
          <p>
            <label>
              Def leaders{' '}
              <select name="defLeaderRoleId">
                <option value="">Everyone in the group</option>
                {options.roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
            </label>
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button disabled={!options}>Create group</button> <button type="button" onClick={onDone}>Cancel</button>
    </form>
  )
}
