import type { GroupTroops } from '@testudo/protocol'
import { useEffect, useState } from 'react'
import { amount, coordinates } from './callParts.tsx'
import type { Group } from './Groups.tsx'
import { span } from './readiness.ts'
import { UnitIcon } from './UnitIcon.tsx'
import { namedUnits } from './units.ts'

export function Troops({ group }: { group: Group }) {
  const [troops, setTroops] = useState<GroupTroops | null>(null)

  useEffect(() => {
    setTroops(null)
    void fetch(`/api/groups/${group.id}/troops`)
      .then((res) => (res.ok ? res.json() : null))
      .then(setTroops)
  }, [group.id])

  return (
    <>
      <header className="page-head">
        <h1 className="headline">Troops</h1>
        <p className="lede">
          {group.name} on {group.gameworld}.{' '}
          {group.role === 'member'
            ? 'Your troops are shown to you and to the def leaders and admins of the group.'
            : 'You see the troops of every account because you lead the defense of the group. A member sees only their own.'}
        </p>
      </header>
      <section className="section">
        <p className="section-hint">
          The troops that belong to each village, wherever they are right now. They come from the
          game pages sent on the dashboard: the troops tab of the village statistics gives every
          village at once, and a village's rally point gives that village, as long as no filter
          is chosen on it. A rally point with a long list of movements shows only some of them.
          The troops it gives are then marked as not all counted, and where troops are already
          kept for the village, whoever pastes it is asked which to keep.
        </p>
        {troops?.accounts.length === 0 && (
          <div className="card">
            <p className="empty">
              No account is synced yet. One appears when a game page is sent on the dashboard.
            </p>
          </div>
        )}
      </section>
      {troops?.accounts.map((account) => (
        <section key={account.account} className="section">
          <h2 className="section-title">{account.account}</h2>
          <div className="card">
            <ul className="rows" aria-label={`Villages of ${account.account}`}>
              {account.villages.map((village) => (
                <li key={coordinates(village)} className="row">
                  <span className="row-name">
                    {village.name} {coordinates(village)}
                  </span>
                  {village.troops ? (
                    <>
                      <span className="row-meta row-end">
                        {village.troops.partial && 'At least '}
                        {amount(village.troops.upkeep)} upkeep, read{' '}
                        {span(Date.now() - Date.parse(village.troops.readAt))} ago
                      </span>
                      {village.troops.partial && (
                        <span className="tag" data-quiet="true">
                          Not all counted
                        </span>
                      )}
                      <span className="troops">
                        {village.troops.upkeep === 0
                          ? 'No troops'
                          : namedUnits(village.troops.units).map(({ unit, count, name, glyph }) => (
                              <span key={unit} className="unit-count" data-name={name}>
                                <UnitIcon glyph={glyph} />
                                {amount(count)}
                                <span className="visually-hidden"> {name}</span>
                              </span>
                            ))}
                      </span>
                    </>
                  ) : (
                    <span className="row-meta row-end">Not read yet</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      ))}
    </>
  )
}
