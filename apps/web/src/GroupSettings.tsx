import type { GroupSettings as Settings } from '@testudo/protocol'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ROLE_LABEL, type Group } from './Groups.tsx'
import { Link } from './route.tsx'

export function GroupSettings({ group, userId }: { group: Group; userId: number }) {
  const [settings, setSettings] = useState<Settings | null | undefined>()
  const [saved, setSaved] = useState<'alliance' | 'def calls' | 'scouting' | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const res = await fetch(`/api/groups/${group.id}/settings`)
    setSettings(res.ok ? await res.json() : null)
  }, [group.id])
  useEffect(() => {
    setSettings(undefined)
    setSaved(null)
    setError('')
    void load()
  }, [load])

  async function chooseAlliance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const chosen = new FormData(event.currentTarget).get('allianceId')
    const res = await fetch(`/api/groups/${group.id}/alliance`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ allianceId: chosen ? Number(chosen) : null }),
    })
    setSaved(res.ok ? 'alliance' : null)
  }

  async function saveDefCalls(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const res = await fetch(`/api/groups/${group.id}/def-calls`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        // Without the list of channels there is no field, and the channel stays as it is.
        defChannelId: form.get('defChannelId') ?? settings?.defChannelId,
        pingDistance: Number(form.get('pingDistance')),
      }),
    })
    setSaved(res.ok ? 'def calls' : null)
    setError(res.ok ? '' : ((await res.json().catch(() => null))?.error ?? 'That was not saved.'))
  }

  async function saveScouting(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const res = await fetch(`/api/groups/${group.id}/scouting`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scoutChannelId: new FormData(event.currentTarget).get('scoutChannelId') || null,
      }),
    })
    setSaved(res.ok ? 'scouting' : null)
  }

  async function markDefender(personId: number, defender: boolean) {
    // The tick shows at once; the reload below puts it back if the change was refused.
    setSettings(
      (current) =>
        current && {
          ...current,
          people: current.people.map((person) =>
            person.userId === personId ? { ...person, defender } : person,
          ),
        },
    )
    await fetch(`/api/groups/${group.id}/people/${personId}/defender`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ defender }),
    })
    await load()
  }

  async function giveRole(personId: number, role: string) {
    await fetch(`/api/groups/${group.id}/people/${personId}/role`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: role || null }),
    })
    await load()
  }

  return (
    <>
      <header className="page-head">
        <Link className="back" to={`/groups/${group.id}`}>
          Dashboard
        </Link>
        <h1 className="headline">Group settings</h1>
        <p className="lede">
          {settings === null
            ? `Only an admin of ${group.name} can open this page.`
            : `${group.name}. Only its admins can open this page.`}
        </p>
      </header>

      {settings && (
        <section className="section">
          <h2 className="section-title">Alliance</h2>
          <form className="card" onSubmit={chooseAlliance}>
            <div className="card-body">
              {settings.alliances.length === 0 ? (
                <p className="field-hint">
                  The map of this gameworld is not imported yet, so there is no alliance to choose.
                  It takes a minute after a group is created.
                </p>
              ) : (
                <>
                  <label className="field field-last">
                    <span className="field-label">Alliance of this group</span>
                    <select
                      name="allianceId"
                      defaultValue={settings.allianceId ?? ''}
                      onChange={() => setSaved(null)}
                    >
                      <option value="">None</option>
                      {settings.alliances.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.tag} · {option.players} {option.players === 1 ? 'player' : 'players'}
                        </option>
                      ))}
                    </select>
                    <span className="field-hint">
                      Testudo then counts how many of the alliance's players are in Testudo.
                    </span>
                  </label>
                  <div className="form-actions">
                    <button className="button button-small">Save alliance</button>
                    {saved === 'alliance' && (
                      <span className="tag" role="status">
                        Saved
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
          </form>
        </section>
      )}

      {settings && (
        <section className="section">
          <h2 className="section-title">Def calls</h2>
          <form className="card" onSubmit={saveDefCalls} onChange={() => setSaved(null)}>
            <div className="card-body">
              {settings.channels ? (
                <label className="field">
                  <span className="field-label">Channel for def calls</span>
                  <select name="defChannelId" defaultValue={settings.defChannelId}>
                    {settings.channels.map((channel) => (
                      <option key={channel.id} value={channel.id}>
                        #{channel.name}
                      </option>
                    ))}
                  </select>
                  <span className="field-hint">
                    New calls are posted here. A call that is already open stays where it is.
                  </span>
                </label>
              ) : (
                <p className="field-hint field">
                  The channel cannot be changed right now, because the Testudo bot does not see
                  this group's Discord server. Check that the bot is still in it.
                </p>
              )}
              <label className="field field-last">
                <span className="field-label">Ping defenders within</span>
                <input
                  name="pingDistance"
                  type="number"
                  min={1}
                  max={600}
                  required
                  defaultValue={settings.pingDistance}
                />
                <span className="field-hint">
                  In fields. When a call is posted, the bot mentions the defenders who have a
                  synced village within this distance of the attacked one. Tick who is a defender
                  in the list below.
                </span>
              </label>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <div className="form-actions">
                <button className="button button-small">Save def calls</button>
                {saved === 'def calls' && (
                  <span className="tag" role="status">
                    Saved
                  </span>
                )}
              </div>
            </div>
          </form>
        </section>
      )}

      {settings?.channels && (
        <section className="section">
          <h2 className="section-title">Scouting</h2>
          <form className="card" onSubmit={saveScouting} onChange={() => setSaved(null)}>
            <div className="card-body">
              <label className="field field-last">
                <span className="field-label">Channel for scout reports</span>
                <select name="scoutChannelId" defaultValue={settings.scoutChannelId ?? ''}>
                  <option value="">The channel for def calls</option>
                  {settings.channels.map((channel) => (
                    <option key={channel.id} value={channel.id}>
                      #{channel.name}
                    </option>
                  ))}
                </select>
                <span className="field-hint">
                  When a member pastes a scout report on a village somebody asked about, the bot
                  posts it here and mentions whoever asked.
                </span>
              </label>
              <div className="form-actions">
                <button className="button button-small">Save scouting</button>
                {saved === 'scouting' && (
                  <span className="tag" role="status">
                    Saved
                  </span>
                )}
              </div>
            </div>
          </form>
        </section>
      )}

      {settings && (
        <section className="section">
          <h2 className="section-title">Roles and defenders</h2>
          <p className="section-hint">
            Whoever can manage the group's Discord server is an admin, and everyone else joins as
            a member. Add the def leader or admin role here, and tick the people to ping about
            attacks near their villages. People are listed once they have signed in or answered a
            call.
          </p>
          <div className="card">
            <ul className="rows">
              {settings.people.map((person) => (
                <li key={person.userId} className="row row-centered">
                  <span className="row-name">{person.name}</span>
                  <span className="row-meta">{ROLE_LABEL[person.discordRole]} in Discord</span>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={person.defender}
                      aria-label={`${person.name} is a defender`}
                      onChange={(event) => void markDefender(person.userId, event.target.checked)}
                    />
                    Defender
                  </label>
                  {person.userId === userId ? (
                    <span className="tag" data-quiet="true">
                      You
                    </span>
                  ) : (
                    <select
                      className="row-select"
                      aria-label={`Added role for ${person.name}`}
                      value={person.givenRole ?? ''}
                      onChange={(event) => void giveRole(person.userId, event.target.value)}
                    >
                      <option value="">No added role</option>
                      <option value="def_leader">{ROLE_LABEL.def_leader}</option>
                      <option value="admin">{ROLE_LABEL.admin}</option>
                    </select>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </>
  )
}
