import type { GroupSettings as Settings } from '@testudo/protocol'
import { useCallback, useEffect, useState } from 'react'
import { ROLE_LABEL, type Group } from './Groups.tsx'
import { Link } from './route.tsx'

export function GroupSettings({ group, userId }: { group: Group; userId: number }) {
  const [settings, setSettings] = useState<Settings | null | undefined>()

  const load = useCallback(async () => {
    const res = await fetch(`/api/groups/${group.id}/settings`)
    setSettings(res.ok ? await res.json() : null)
  }, [group.id])
  useEffect(() => {
    setSettings(undefined)
    void load()
  }, [load])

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
