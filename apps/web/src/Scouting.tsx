import type { ScoutKind, ScoutRequest } from '@testudo/protocol'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { coordinates } from './callParts.tsx'
import { CoordinateInputs } from './CoordinateInputs.tsx'
import type { Group } from './Groups.tsx'
import { go, Link } from './route.tsx'

const REFRESH_MS = 10_000
const KIND: Record<ScoutKind, string> = {
  resources: 'Troops and resources',
  defenses: 'Troops and defenses',
}

export function ScoutRequests({
  group,
  userId,
  reloadOn,
}: {
  group: Group
  userId: number
  // Changes when a page was pasted, which can have answered a request.
  reloadOn: number
}) {
  const [requests, setRequests] = useState<ScoutRequest[] | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const res = await fetch(`/api/scouting?group=${group.id}`)
    if (res.ok) setRequests((await res.json()).requests)
  }, [group.id])
  useEffect(() => {
    setRequests(null)
    void load()
    const timer = setInterval(load, REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])
  useEffect(() => void load(), [load, reloadOn])

  async function act(request: ScoutRequest, method: string, path: string) {
    setError('')
    const res = await fetch(`/api/scouting/${request.id}${path}`, { method })
    if (!res.ok) setError((await res.json().catch(() => null))?.error ?? 'That did not work. Try again.')
    await load()
  }

  function cancel(request: ScoutRequest) {
    if (confirm('Cancel this scouting request for everyone?')) void act(request, 'POST', '/cancel')
  }

  return (
    <section className="section">
      <div className="section-head">
        <h2 className="section-title">Scouting requests</h2>
        <Link className="button button-small" to={`/groups/${group.id}/scout`}>
          Request scouting
        </Link>
      </div>
      <div className="card">
        {requests?.length === 0 ? (
          <p className="empty">Nobody is asking for a village to be scouted.</p>
        ) : (
          <ul className="rows">
            {requests?.map((request) => (
              <li key={request.id} className="row row-centered">
                <span className="row-name">
                  {request.village?.name ?? 'Unknown village'} {coordinates(request)}
                </span>
                <span className="row-meta scout-about">
                  {KIND[request.kind]}. {request.village && `${request.village.player}. `}
                  Asked by {request.requestedBy.name}
                </span>
                {request.scout ? (
                  <span className="tag">
                    {request.scout.userId === userId
                      ? 'You are scouting'
                      : `${request.scout.name} is scouting`}
                  </span>
                ) : (
                  <button
                    className="button button-small"
                    onClick={() => void act(request, 'POST', '/scout')}
                  >
                    I'll scout it
                  </button>
                )}
                {request.scout?.userId === userId && (
                  <button
                    className="button-quiet button-small"
                    onClick={() => void act(request, 'DELETE', '/scout')}
                  >
                    Step back
                  </button>
                )}
                {(group.role !== 'member' || request.requestedBy.userId === userId) && (
                  <button className="button-quiet button-small" onClick={() => cancel(request)}>
                    Cancel
                  </button>
                )}
                {request.note && <span className="scout-note">{request.note}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && (
        <p className="error section-actions" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

type Target = { name: string; player: string } | null

export function NewScoutRequest({ group }: { group: Group }) {
  const [x, setX] = useState('')
  const [y, setY] = useState('')
  const [target, setTarget] = useState<Target | undefined>(undefined)
  const [error, setError] = useState('')

  useEffect(() => {
    setTarget(undefined)
    if (x === '' || y === '') return
    const lookup = new AbortController()
    fetch(`/api/calls/target?group=${group.id}&x=${x}&y=${y}`, { signal: lookup.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => body && setTarget(body.village))
      .catch(() => {})
    return () => lookup.abort()
  }, [group.id, x, y])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const res = await fetch('/api/scouting', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        groupId: group.id,
        x: Number(x),
        y: Number(y),
        ...Object.fromEntries(new FormData(event.currentTarget)),
      }),
    })
    if (res.ok) return go(`/groups/${group.id}`)
    setError((await res.json().catch(() => null))?.error ?? 'The request was not made. Try again.')
  }

  return (
    <>
      <header className="page-head">
        <Link className="back" to={`/groups/${group.id}`}>
          Dashboard
        </Link>
        <h1 className="headline">Request scouting</h1>
        <p className="lede">
          {group.name} on {group.gameworld}. The request is listed on the dashboard, where a member
          can say they will scout it. When somebody pastes their scout report on the village into
          Testudo, it is posted in Discord with a mention of you.
        </p>
      </header>
      <section className="section">
        <form className="card" onSubmit={submit}>
          <div className="card-body">
            <div className="field">
              <span className="field-label">Village to scout</span>
              <CoordinateInputs x={x} y={y} onX={setX} onY={setY} />
              <span className="field-hint" aria-live="polite">
                {target === undefined
                  ? 'The coordinates of the village.'
                  : target
                    ? `${target.name}, a village of ${target.player}.`
                    : 'The map has no village there. It updates once a day, so check the coordinates unless the village is new.'}
              </span>
            </div>
            <label className="field">
              <span className="field-label">What to scout</span>
              <select name="kind" defaultValue="" required>
                <option value="" disabled>
                  Choose one
                </option>
                {Object.entries(KIND).map(([kind, label]) => (
                  <option key={kind} value={kind}>
                    {label}
                  </option>
                ))}
              </select>
              <span className="field-hint">
                Scouts look at one or the other. Testudo cannot read a report of defenses yet:
                whoever scouts tells you what they found, and you cancel the request.
              </span>
            </label>
            <label className="field">
              <span className="field-label">Note</span>
              <input name="note" maxLength={200} />
              <span className="field-hint">
                Optional. What you want to know, or by when.
              </span>
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <button className="button">Request scouting</button>
            </div>
          </div>
        </form>
      </section>
    </>
  )
}
