import type { DefCall } from '@testudo/protocol'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { amount, coordinates, Countdown, Progress } from './callParts.tsx'
import { Link } from './route.tsx'

const REFRESH_MS = 10_000

const clock = (instant: string) =>
  new Date(instant).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

export function Call({ id, userId }: { id: string; userId: number }) {
  const [view, setView] = useState<{ call: DefCall; canCancel: boolean } | null | undefined>()
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const res = await fetch(`/api/calls/${id}`)
    if (res.ok) setView(await res.json())
    else if (res.status === 404) setView(null)
  }, [id])
  useEffect(() => {
    void load()
    const timer = setInterval(load, REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])

  async function act(path: string, init: RequestInit) {
    setError('')
    const res = await fetch(`/api/calls/${id}${path}`, init)
    if (!res.ok) setError((await res.json().catch(() => null))?.error ?? 'That did not work. Try again.')
    await load()
    return res.ok
  }

  async function logSent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const sent = await act('/sent', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ upkeep: Number(new FormData(form).get('upkeep')) }),
    })
    if (sent) form.reset()
  }

  async function openDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    await act('/open', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        upkeepNeeded: Number(form.get('upkeepNeeded')),
        note: form.get('note'),
      }),
    })
  }

  function cancel(ask: string) {
    if (confirm(ask)) void act('/cancel', { method: 'POST' })
  }

  if (view === undefined) return null
  if (view === null) {
    return (
      <header className="page-head">
        <Link className="back" to="/">
          Dashboard
        </Link>
        <h1 className="headline">No such call.</h1>
        <p className="lede">It is not in any of your groups. Check that you opened the right link.</p>
      </header>
    )
  }

  const { call, canCancel } = view
  const open = call.status === 'open'
  const draft = call.status === 'draft'
  const sending = call.pledges.filter((pledge) => pledge.response === 'sending')
  const cantHelp = call.pledges.filter((pledge) => pledge.response === 'cant_help')

  return (
    <>
      <header className="page-head">
        <Link className="back" to={`/groups/${call.groupId}`}>
          Dashboard
        </Link>
        <h1 className="headline">{call.village?.name ?? 'Unknown village'}</h1>
        <p className="lede">
          {coordinates(call)}
          {call.village && `, a village of ${call.village.player}`}
        </p>
      </header>

      <section className="section">
        <div className="card">
          <div className="card-body call-status">
            <p className="call-landing">
              {call.status === 'cancelled' ? (
                'Cancelled'
              ) : call.status === 'landed' ? (
                `Landed at ${clock(call.landingAt)}`
              ) : (
                <>
                  Lands in <Countdown to={call.landingAt} />
                  <span className="call-clock">at {clock(call.landingAt)}</span>
                </>
              )}
            </p>
            {draft ? (
              <p className="call-note">
                Nobody has called for defense here yet. Most attacks are fakes, so Testudo tells
                nobody until a person says how much is needed.
              </p>
            ) : (
              <Progress call={call} />
            )}
            {call.note && <p className="call-note">{call.note}</p>}
            <p className="call-by">
              {call.createdBy ? `Called by ${call.createdBy}` : 'Seen in the rally point'}
              {sending.length > 0 && `. Sending: ${sending.map((pledge) => pledge.user).join(', ')}`}
              {cantHelp.length > 0 &&
                `. Can't help: ${cantHelp.map((pledge) => pledge.user).join(', ')}`}
            </p>
          </div>
        </div>
      </section>

      {draft && (
        <section className="section">
          {canCancel ? (
            <form className="card" onSubmit={openDraft}>
              <div className="card-body">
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
                  <span className="field-hint">
                    Optional. What is coming, or which troops help most.
                  </span>
                </label>
                <div className="form-actions">
                  <button className="button">Call for defense</button>
                  <button
                    type="button"
                    className="button-quiet"
                    onClick={() => cancel('Dismiss these attacks? No call is made for them.')}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <p className="notice">
              Only {call.village?.player ?? 'the attacked player'}, def leaders and admins can call
              for defense here.
            </p>
          )}
          {error && (
            <p className="error section-actions" role="alert">
              {error}
            </p>
          )}
        </section>
      )}

      {call.attacks.length > 0 && (
        <section className="section">
          <h2 className="section-title">Attacks seen</h2>
          <p className="section-hint">
            As the rally point showed them when it was last pasted. It does not say which troops
            are coming.
          </p>
          <div className="card">
            <ul className="rows">
              {call.attacks.map((attack, index) => (
                <li key={index} className="row">
                  <span className="row-name">
                    {attack.village?.name ?? 'Unknown village'} {coordinates(attack)}
                  </span>
                  <span className="row-meta">
                    {attack.village && `${attack.village.player}, `}
                    {Date.parse(attack.landingAt) > Date.now() ? 'lands' : 'landed'} at{' '}
                    {clock(attack.landingAt)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <section className="section">
        <h2 className="section-title">Troops sent</h2>
        <div className="card">
          {call.reinforcements.length === 0 ? (
            <p className="empty">Nothing sent yet.</p>
          ) : (
            <ul className="rows">
              {call.reinforcements.map((sent) => (
                <li key={sent.id} className="row">
                  <span className="row-name">{sent.sender}</span>
                  <span className="row-meta">{amount(sent.upkeep)}&nbsp;upkeep</span>
                  {open && !sent.verified && sent.userId === userId && (
                    <button
                      className="button-quiet button-small"
                      onClick={() => void act(`/sent/${sent.id}`, { method: 'DELETE' })}
                    >
                      Remove
                    </button>
                  )}
                  <span className="tag" data-quiet={!sent.verified}>
                    {sent.verified ? 'Verified' : 'Unverified'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {open && (
          <form className="card section-actions" onSubmit={logSent}>
            <div className="card-body">
              <label className="field">
                <span className="field-label">Troops you sent</span>
                <input name="upkeep" type="number" min={1} max={10000000} required />
                <span className="field-hint">
                  As crop upkeep. Entered by hand, so it shows as unverified.
                </span>
              </label>
              <div className="form-actions">
                <button className="button">Log sent troops</button>
              </div>
            </div>
          </form>
        )}
        {error && !draft && (
          <p className="error section-actions" role="alert">
            {error}
          </p>
        )}
      </section>

      {canCancel && !draft && (
        <section className="section">
          <button className="button-quiet" onClick={() => cancel('Cancel this call for everyone?')}>
            Cancel call
          </button>
        </section>
      )}
    </>
  )
}
