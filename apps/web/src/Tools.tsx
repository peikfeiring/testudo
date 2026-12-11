import type { InactiveVillages } from '@testudo/protocol'
import { useEffect, useState, type FormEvent } from 'react'
import { amount, coordinates } from './callParts.tsx'
import { CoordinateInputs } from './CoordinateInputs.tsx'
import type { Group } from './Groups.tsx'

type Village = { name: string; x: number; y: number }

const BY_COORDINATES = 'coordinates'
const days = (count: number) => `${count} ${count === 1 ? 'day' : 'days'}`

function InactiveFinder({ group }: { group: Group }) {
  const [mine, setMine] = useState<Village[] | null>(null)
  // The position of one of the member's own villages in the list, or BY_COORDINATES.
  const [around, setAround] = useState('')
  const [x, setX] = useState('')
  const [y, setY] = useState('')
  const [asked, setAsked] = useState<number | null>(null)
  const [found, setFound] = useState<InactiveVillages | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    setFound(null)
    fetch(`/api/calls/villages?group=${group.id}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        const villages: Village[] = body?.villages ?? []
        setMine(villages)
        setAround(villages.length === 0 ? BY_COORDINATES : '0')
      })
  }, [group.id])

  const own = around === BY_COORDINATES ? undefined : mine?.[Number(around)]

  async function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const form = new FormData(event.currentTarget)
    const query = new URLSearchParams({
      x: String(own ? own.x : x),
      y: String(own ? own.y : y),
      distance: String(form.get('distance')),
      days: String(form.get('days')),
    })
    const res = await fetch(`/api/groups/${group.id}/tools/inactive?${query}`)
    const body = await res.json().catch(() => null)
    if (!res.ok) {
      setFound(null)
      return setError(body?.error ?? 'The search did not work. Try again.')
    }
    setAsked(Number(form.get('days')))
    setFound(body)
  }

  return (
    <section className="section">
      <h2 className="section-title">Inactive finder</h2>
      <p className="section-hint">
        Villages of players whose population has not grown for a number of days, nearest first.
        It works from the map the game publishes each night. Your own alliance and the Natars are
        left out.
      </p>
      <form className="card" onSubmit={find}>
        <div className="card-body">
          {mine && mine.length > 0 && (
            <label className="field">
              <span className="field-label">Around</span>
              <select value={around} onChange={(event) => setAround(event.target.value)}>
                {mine.map((village, index) => (
                  <option key={index} value={index}>
                    {village.name} ({village.x}|{village.y})
                  </option>
                ))}
                <option value={BY_COORDINATES}>Another place, by coordinates</option>
              </select>
            </label>
          )}
          {mine && around === BY_COORDINATES && (
            <div className="field">
              <span className="field-label">{mine.length > 0 ? 'Coordinates' : 'Around'}</span>
              <CoordinateInputs x={x} y={y} onX={setX} onY={setY} />
            </div>
          )}
          <label className="field">
            <span className="field-label">Within</span>
            <input name="distance" type="number" min={1} max={100} defaultValue={20} required />
            <span className="field-hint">In fields, in a straight line. 100 at most.</span>
          </label>
          <label className="field field-last">
            <span className="field-label">No growth for at least</span>
            <input name="days" type="number" min={1} max={60} defaultValue={3} required />
            <span className="field-hint">In days.</span>
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="form-actions">
            <button className="button">Find inactive villages</button>
          </div>
        </div>
      </form>
      {found && asked !== null && (
        <div className="card section-actions">
          {found.villages.length === 0 ? (
            <p className="empty" role="status">
              {found.watchedDays < asked
                ? `Testudo has followed this gameworld for ${days(found.watchedDays)}, so it cannot yet know of anybody who has stood still for ${days(asked)}.`
                : 'No inactive village that near.'}
            </p>
          ) : (
            <ul className="rows" aria-label="Inactive villages">
              {found.villages.map((village) => (
                <li key={coordinates(village)} className="row row-centered">
                  <span className="row-name">
                    {village.name} {coordinates(village)}
                  </span>
                  <span className="row-meta finder-about">
                    {village.player}
                    {village.alliance && ` of ${village.alliance}`}, population{' '}
                    {amount(village.population)}
                    {village.playerPopulation !== village.population &&
                      ` of the player's ${amount(village.playerPopulation)}`}
                    , {village.distance.toFixed(1)} fields away
                  </span>
                  <span className="tag">No growth for {days(village.inactiveDays)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

export function Tools({ group }: { group: Group }) {
  return (
    <>
      <header className="page-head">
        <h1 className="headline">Tools</h1>
        <p className="lede">
          {group.name} on {group.gameworld}.
        </p>
      </header>
      <InactiveFinder group={group} />
    </>
  )
}
