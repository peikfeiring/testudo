import type { DefCall, GroupStatus } from '@testudo/protocol'
import { useEffect, useState } from 'react'
import { amount, coordinates, Countdown, Progress, Wall } from './callParts.tsx'
import { Shields } from './Formation.tsx'
import { ROLE_LABEL, type Conflict, type Group } from './Groups.tsx'
import { readiness, span } from './readiness.ts'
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

  useEffect(() => {
    setCalls(null)
    setStatus(null)
    const load = () => {
      void fetch(`/api/calls?group=${group.id}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => body && setCalls(body.calls))
      void fetch(`/api/groups/${group.id}/status`)
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => body && setStatus(body))
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => clearInterval(timer)
  }, [group.id])

  const checks = status ? readiness(extensionConnected, status.mine, Date.now()) : []
  const inPlace = checks.filter((check) => check.locked).length
  const coverage = status?.coverage
  const alliance = coverage?.alliance
  const everyoneJoined = !!alliance && alliance.syncedPlayers >= alliance.players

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

      {status && status.underAttack.length > 0 && (
        <section className="section">
          <h2 className="section-title">Villages under attack</h2>
          <p className="section-hint">
            As the game showed it when each player last had it open. An attack that has landed
            stays listed until that player opens the game again.
          </p>
          <div className="card">
            <ul className="rows">
              {status.underAttack.map((attacked) => (
                <li key={coordinates(attacked)} className="row row-centered">
                  <span className="row-name">
                    {attacked.village} {coordinates(attacked)}
                  </span>
                  <span className="row-meta">
                    {attacked.account}, read {span(Date.now() - Date.parse(attacked.readAt))} ago
                  </span>
                  <span className="tag" data-alarm="true">
                    {plural(attacked.attacks, 'attack')}
                  </span>
                  {attacked.callId === null ? (
                    <Link
                      className="button button-small"
                      to={`/groups/${group.id}/call?x=${attacked.x}&y=${attacked.y}`}
                    >
                      Call for defense
                    </Link>
                  ) : (
                    <Link className="link" to={`/calls/${attacked.callId}`}>
                      Open call
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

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

      {coverage && !everyoneJoined && (
        <section className="section">
          <h2 className="section-title">Alliance status</h2>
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
                  <dd>{amount(coverage.accounts.length)}</dd>
                </div>
              )}
              <div>
                <dt>Villages synced</dt>
                <dd>{amount(coverage.accounts.reduce((sum, account) => sum + account.villages, 0))}</dd>
              </div>
              <div>
                <dt>People signed in</dt>
                <dd>{amount(coverage.members)}</dd>
              </div>
            </dl>
            {alliance ? (
              <p className="coverage">
                <Wall solid={alliance.syncedPlayers} of={alliance.players} />
                <span>
                  On the map {alliance.tag} has {plural(alliance.players, 'player')},{' '}
                  {plural(alliance.villages, 'village')} and a population of{' '}
                  {amount(alliance.population)}.
                </span>
              </p>
            ) : (
              group.role === 'admin' && (
                <p className="coverage">
                  <span>
                    This group is not linked to its alliance yet.{' '}
                    <Link className="link" to={`/groups/${group.id}/settings`}>
                      Choose the alliance
                    </Link>{' '}
                    to see how many of its players are in Testudo.
                  </span>
                </p>
              )
            )}
            {coverage.accounts.length === 0 ? (
              <p className="empty card-results">
                No account is synced yet. One appears when a member opens the game with the
                extension connected.
              </p>
            ) : (
              <ul className="rows card-results">
                {coverage.accounts.map((account) => (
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
        </section>
      )}
    </>
  )
}
