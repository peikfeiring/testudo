import type { ReactNode } from 'react'

export type Shield = { name: string; state: string; locked: boolean }

// The three things a member needs before Testudo works for them, drawn as shields.
// A shield that is not yet in place hangs out of line; it drops into the wall when
// its condition becomes true.
export function Shields({ shields, compact = false }: { shields: Shield[]; compact?: boolean }) {
  return (
    <ul className="shields" data-compact={compact}>
      {shields.map((shield) => (
        <li key={shield.name} className="shield" data-locked={shield.locked}>
          <svg viewBox="0 0 88 128" aria-hidden="true">
            <rect className="shield-body" x="3" y="3" width="82" height="122" rx="16" />
            <rect className="shield-fitting" x="11" y="11" width="66" height="106" rx="10" />
            <line className="shield-fitting" x1="44" y1="11" x2="44" y2="50" />
            <line className="shield-fitting" x1="44" y1="78" x2="44" y2="117" />
            <rect className="shield-fitting shield-plate" x="30" y="50" width="28" height="28" rx="4" />
            <circle className="shield-boss" cx="44" cy="64" r="9" />
          </svg>
          <span className="shield-caption">
            <span className="shield-name">{shield.name}</span>
            <span className="visually-hidden">: </span>
            <span className="shield-state">{shield.state}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

export function Formation({ shields, children }: { shields: Shield[]; children: ReactNode }) {
  return (
    <section className="formation">
      <Shields shields={shields} />
      <div className="formation-text">{children}</div>
    </section>
  )
}
