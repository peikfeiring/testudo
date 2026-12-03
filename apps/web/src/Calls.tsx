import type { DefCall } from '@testudo/protocol'
import { useEffect, useState, type FormEvent } from 'react'
import { coordinates, Countdown, Progress } from './callParts.tsx'
import type { Group } from './Groups.tsx'
import { go, Link } from './route.tsx'

const REFRESH_MS = 10_000

export function Calls({ group }: { group: Group }) {
  const [calls, setCalls] = useState<DefCall[] | null>(null)

  useEffect(() => {
    const load = () =>
      fetch(`/api/calls?group=${group.id}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => body && setCalls(body.calls))
    void load()
    const timer = setInterval(load, REFRESH_MS)
    return () => clearInterval(timer)
  }, [group.id])

  return (
    <>
      <header className="page-head">
        <Link className="back" to="/">
          Your groups
        </Link>
        <h1 className="headline">Def calls</h1>
        <p className="lede">
          {group.name} on {group.gameworld}
        </p>
      </header>

      <section className="section">
        <h2 className="section-title">In progress</h2>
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

      <NewCall groupId={group.id} />
    </>
  )
}

// What the rally point shows next to an attack: hours, minutes and seconds.
function countdownSeconds(text: string) {
  const parts = /^(\d{1,3}):([0-5]\d):([0-5]\d)$/.exec(text.trim())
  return parts ? Number(parts[1]) * 3600 + Number(parts[2]) * 60 + Number(parts[3]) : null
}

type Target = { name: string; player: string } | null

function NewCall({ groupId }: { groupId: number }) {
  const [x, setX] = useState('')
  const [y, setY] = useState('')
  const [target, setTarget] = useState<Target | undefined>(undefined)
  const [error, setError] = useState('')
  const [existingCallId, setExistingCallId] = useState<number | null>(null)

  useEffect(() => {
    setTarget(undefined)
    if (x === '' || y === '') return
    const lookup = new AbortController()
    fetch(`/api/calls/target?group=${groupId}&x=${x}&y=${y}`, { signal: lookup.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => body && setTarget(body.village))
      .catch(() => {})
    return () => lookup.abort()
  }, [groupId, x, y])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setExistingCallId(null)
    const form = new FormData(event.currentTarget)
    const landsInSeconds = countdownSeconds(String(form.get('landsIn')))
    if (landsInSeconds === null) {
      return setError('Write the time until landing as hours:minutes:seconds, like 1:23:45.')
    }
    const res = await fetch('/api/calls', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        groupId,
        x: Number(x),
        y: Number(y),
        landsInSeconds,
        upkeepNeeded: Number(form.get('upkeepNeeded')),
        note: form.get('note'),
      }),
    })
    const body = await res.json().catch(() => null)
    if (res.ok) return go(`/calls/${body.id}`)
    setError(body?.error ?? 'The call was not made. Try again.')
    setExistingCallId(body?.callId ?? null)
  }

  return (
    <section className="section">
      <h2 className="section-title">Call for defense</h2>
      <form className="card" onSubmit={submit}>
        <div className="card-body">
          <div className="field">
            <span className="field-label" id="target-label">
              Attacked village
            </span>
            <span className="coordinate-inputs">
              <input
                type="number"
                min={-400}
                max={400}
                placeholder="x"
                aria-label="x coordinate"
                value={x}
                onChange={(event) => setX(event.target.value)}
                required
              />
              <input
                type="number"
                min={-400}
                max={400}
                placeholder="y"
                aria-label="y coordinate"
                value={y}
                onChange={(event) => setY(event.target.value)}
                required
              />
            </span>
            <span className="field-hint" aria-live="polite">
              {target === undefined
                ? 'The coordinates of the village under attack.'
                : target
                  ? `${target.name}, a village of ${target.player}.`
                  : 'The map has no village there. It updates once a day, so check the coordinates unless the village is new.'}
            </span>
          </div>
          <label className="field">
            <span className="field-label">Lands in</span>
            <input name="landsIn" placeholder="1:23:45" inputMode="numeric" required />
            <span className="field-hint">The countdown next to the attack in the rally point.</span>
          </label>
          <label className="field">
            <span className="field-label">Defense needed</span>
            <input name="upkeepNeeded" type="number" min={1} max={10000000} required />
            <span className="field-hint">
              As crop upkeep of the troops. A foot soldier eats 1, a rider 2 or 3.
            </span>
          </label>
          <label className="field">
            <span className="field-label">Note</span>
            <input name="note" maxLength={500} />
            <span className="field-hint">Optional. What is coming, or which troops help most.</span>
          </label>
          {error && (
            <p className="error" role="alert">
              {error}{' '}
              {existingCallId !== null && (
                <Link className="link" to={`/calls/${existingCallId}`}>
                  Open that call
                </Link>
              )}
            </p>
          )}
          <div className="form-actions">
            <button className="button">Call for defense</button>
          </div>
        </div>
      </form>
    </section>
  )
}
