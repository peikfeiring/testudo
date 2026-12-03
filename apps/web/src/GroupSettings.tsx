import type { GroupSettings as Settings } from '@testudo/protocol'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ROLE_LABEL, type Group } from './Groups.tsx'
import { Link } from './route.tsx'

export function GroupSettings({ group, userId }: { group: Group; userId: number }) {
  const [settings, setSettings] = useState<Settings | null | undefined>()
  const [allianceSaved, setAllianceSaved] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch(`/api/groups/${group.id}/settings`)
    setSettings(res.ok ? await res.json() : null)
  }, [group.id])
  useEffect(() => {
    setSettings(undefined)
    setAllianceSaved(false)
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
    setAllianceSaved(res.ok)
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
                      onChange={() => setAllianceSaved(false)}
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
                    {allianceSaved && (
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
          <h2 className="section-title">Roles</h2>
          <p className="section-hint">
            Everyone gets a role from the group's Discord server. A role you add here counts when
            it is the higher one, and never takes away what Discord gives. People are listed once
            they have signed in or answered a call.
          </p>
          <div className="card">
            <ul className="rows">
              {settings.people.map((person) => (
                <li key={person.userId} className="row row-centered">
                  <span className="row-name">{person.name}</span>
                  <span className="row-meta">{ROLE_LABEL[person.discordRole]} in Discord</span>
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
