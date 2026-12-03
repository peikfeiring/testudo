import type { DefCall, GroupStatus } from '@testudo/protocol'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { amount, coordinates, Countdown, Progress, Wall } from './callParts.tsx'
import { Shields } from './Formation.tsx'
import { ROLE_LABEL, type Conflict, type Group } from './Groups.tsx'
import { readiness } from './readiness.ts'
import { Link } from './route.tsx'

const REFRESH_MS = 10_000

const plural = (count: number, one: string, many = `${one}s`) =>
  `${amount(count)} ${count === 1 ? one : many}`

export function Dashboard({
  group,
  extensionConnected,
  conflicts,
}: {
  group: Group
  extensionConnected: boolean
  conflicts: Conflict[]
}) {
  const [calls, setCalls] = useState<DefCall[] | null>(null)
  const [status, setStatus] = useState<GroupStatus | null>(null)

  const [choosing, setChoosing] = useState(false)

  const loadStatus = useCallback(
    () =>
      fetch(`/api/groups/${group.id}/status`)
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => body && setStatus(body)),
    [group.id],
  )
  useEffect(() => {
    setCalls(null)
    setStatus(null)
    setChoosing(false)
    const load = () => {
      void fetch(`/api/calls?group=${group.id}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => body && setCalls(body.calls))
      void loadStatus()
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => clearInterval(timer)
  }, [group.id, loadStatus])

  async function chooseAlliance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const chosen = new FormData(event.currentTarget).get('allianceId')
    const res = await fetch(`/api/groups/${group.id}/alliance`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ allianceId: chosen ? Number(chosen) : null }),
    })
    if (!res.ok) return
    await loadStatus()
    setChoosing(false)
  }

  const checks = status ? readiness(extensionConnected, status.mine, Date.now()) : []
  const inPlace = checks.filter((check) => check.locked).length
  const alliance = status?.alliance
  const alliances = status?.alliances

  return (
    <>
      <header className="dash-head">
        <div>
          <p className="eyebrow">
            {group.gameworld} · {ROLE_LABEL[group.role]}
            {group.role === 'admin' && (
              <>
                {' · '}
                <Link className="link" to={`/groups/${group.id}/settings`}>
                  Group settings
                </Link>
              </>
            )}
          </p>
          <h1 className="headline">{group.name}</h1>
        </div>
        {status && (
          <div className="readiness">
            <p className="eyebrow">
              {inPlace === checks.length
                ? 'You are all set'
                : `${inPlace} of ${checks.length} in place`}
            </p>
            <Shields shields={checks} compact />
          </div>
        )}
      </header>
      {checks.map(
        (check) =>
          check.advice && (
            <p key={check.name} className="notice">
              {check.advice}
            </p>
          ),
      )}
      {conflicts.map((conflict) => (
        <p key={conflict.group} className="notice">
          You were not added to {conflict.group}, because you are already in {conflict.keptGroup}{' '}
          on the same gameworld.
        </p>
      ))}

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Active def calls</h2>
          <Link className="button button-small" to={`/groups/${group.id}/call`}>
            Call for defense
          </Link>
        </div>
        <div className="card">
          {calls?.length === 0 ? (
            <p className="empty">No village is calling for defense right now.</p>
          ) : (
            <ul className="rows">
              {calls?.map((call) => (
                <li key={call.id}>
                  <Link className="row call-row" to={`/calls/${call.id}`}>
                    <span className="row-name">
                      {call.village?.name ?? 'Unknown village'} {coordinates(call)}
                    </span>
                    <span className="row-meta">
                      lands in <Countdown to={call.landingAt} />
                    </span>
                    <Progress call={call} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Alliance status</h2>
        {status && (
          <div className="card">
            <dl className="figures">
              {alliance ? (
                <div>
                  <dt>{alliance.tag} players in Testudo</dt>
                  <dd>
                    {amount(alliance.syncedPlayers)}
                    <span className="figure-of"> / {amount(alliance.players)}</span>
                  </dd>
                </div>
              ) : (
                <div>
                  <dt>Accounts synced</dt>
                  <dd>{amount(status.accounts.length)}</dd>
                </div>
              )}
              <div>
                <dt>Villages synced</dt>
                <dd>{amount(status.accounts.reduce((sum, account) => sum + account.villages, 0))}</dd>
              </div>
              <div>
                <dt>People signed in</dt>
                <dd>{amount(status.members)}</dd>
              </div>
            </dl>
            {alliance && !choosing && (
              <p className="coverage">
                <Wall solid={alliance.syncedPlayers} of={alliance.players} />
                <span>
                  On the map {alliance.tag} has {plural(alliance.players, 'player')},{' '}
                  {plural(alliance.villages, 'village')} and a population of{' '}
                  {amount(alliance.population)}.
                </span>
                {alliances && (
                  <button className="button-quiet button-small" onClick={() => setChoosing(true)}>
                    Change alliance
                  </button>
                )}
              </p>
            )}
            {alliances && (choosing || !alliance) && (
              <form className="alliance-form" onSubmit={chooseAlliance}>
                {alliances.length === 0 ? (
                  <p className="field-hint">
                    The map of this gameworld is not imported yet, so there is no alliance to choose.
                    It takes a minute after a group is created.
                  </p>
                ) : (
                  <>
                    <label className="field field-last">
                      <span className="field-label">Alliance of this group</span>
                      <select name="allianceId" defaultValue={alliance?.id ?? ''}>
                        <option value="">None</option>
                        {alliances.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.tag} · {plural(option.players, 'player')}
                          </option>
                        ))}
                      </select>
                      <span className="field-hint">
                        Testudo then counts how many of the alliance's players are in Testudo.
                      </span>
                    </label>
                    <div className="form-actions">
                      <button className="button button-small">Save alliance</button>
                      {choosing && (
                        <button
                          className="button-quiet button-small"
                          type="button"
                          onClick={() => setChoosing(false)}
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </>
                )}
              </form>
            )}
            {status.accounts.length === 0 ? (
              <p className="empty card-results">
                No account is synced yet. One appears when a member opens the game with the
                extension connected.
              </p>
            ) : (
              <ul className="rows card-results">
                {status.accounts.map((account) => (
                  <li key={account.name} className="row">
                    <span className="row-name">{account.name}</span>
                    <span className="row-meta">
                      {plural(account.villages, 'village')}, population {amount(account.population)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </>
  )
}
