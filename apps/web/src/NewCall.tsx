import { useEffect, useState, type FormEvent } from 'react'
import type { Group } from './Groups.tsx'
import { go, Link } from './route.tsx'

// What the rally point shows next to an attack: hours, minutes and seconds.
function countdownSeconds(text: string) {
  const parts = /^(\d{1,3}):([0-5]\d):([0-5]\d)$/.exec(text.trim())
  return parts ? Number(parts[1]) * 3600 + Number(parts[2]) * 60 + Number(parts[3]) : null
}

type Target = { name: string; player: string } | null
type Village = { name: string; x: number; y: number }

const BY_COORDINATES = 'coordinates'

export function NewCall({ group }: { group: Group }) {
  const groupId = group.id
  const [mine, setMine] = useState<Village[] | null>(null)
  // The position of one of the member's own villages in the list, or BY_COORDINATES.
  const [choice, setChoice] = useState('')
  const [x, setX] = useState('')
  const [y, setY] = useState('')
  const [target, setTarget] = useState<Target | undefined>(undefined)
  const [error, setError] = useState('')
  const [existingCallId, setExistingCallId] = useState<number | null>(null)

  useEffect(() => {
    fetch(`/api/calls/villages?group=${groupId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        const villages: Village[] = body?.villages ?? []
        setMine(villages)
        // The dashboard links here with the coordinates of a village under attack.
        const asked = new URLSearchParams(location.search)
        const [askedX, askedY] = [asked.get('x'), asked.get('y')]
        if (askedX === null || askedY === null) {
          return setChoice(villages.length === 0 ? BY_COORDINATES : villages.length === 1 ? '0' : '')
        }
        const own = villages.findIndex(
          (village) => String(village.x) === askedX && String(village.y) === askedY,
        )
        if (own !== -1) return setChoice(String(own))
        setX(askedX)
        setY(askedY)
        setChoice(BY_COORDINATES)
      })
  }, [groupId])

  const byCoordinates = choice === BY_COORDINATES
  const own = choice === '' || byCoordinates ? undefined : mine?.[Number(choice)]

  useEffect(() => {
    setTarget(undefined)
    if (!byCoordinates || x === '' || y === '') return
    const lookup = new AbortController()
    fetch(`/api/calls/target?group=${groupId}&x=${x}&y=${y}`, { signal: lookup.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => body && setTarget(body.village))
      .catch(() => {})
    return () => lookup.abort()
  }, [groupId, byCoordinates, x, y])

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
        x: own ? own.x : Number(x),
        y: own ? own.y : Number(y),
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
    <>
      <header className="page-head">
        <Link className="back" to={`/groups/${groupId}`}>
          Dashboard
        </Link>
        <h1 className="headline">Call for defense</h1>
        <p className="lede">
          {group.name} on {group.gameworld}. The call is posted in Discord at once.
        </p>
      </header>
      <section className="section">
        <form className="card" onSubmit={submit}>
          <div className="card-body">
            {mine && mine.length > 0 && (
              <label className="field">
                <span className="field-label">Attacked village</span>
                <select value={choice} onChange={(event) => setChoice(event.target.value)} required>
                  <option value="" disabled>
                    Choose a village
                  </option>
                  {mine.map((village, index) => (
                    <option key={index} value={index}>
                      {village.name} ({village.x}|{village.y})
                    </option>
                  ))}
                  <option value={BY_COORDINATES}>Another village, by coordinates</option>
                </select>
              </label>
            )}
            {mine && byCoordinates && (
              <div className="field">
                <span className="field-label">
                  {mine.length > 0 ? 'Coordinates' : 'Attacked village'}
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
                    ? mine.length > 0
                      ? 'The coordinates of the village under attack.'
                      : 'The coordinates of the village under attack. Your own villages are offered here once you have pasted a game page into Testudo.'
                    : target
                      ? `${target.name}, a village of ${target.player}.`
                      : 'The map has no village there. It updates once a day, so check the coordinates unless the village is new.'}
                </span>
              </div>
            )}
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
    </>
  )
}
