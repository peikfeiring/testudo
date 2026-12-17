import type { ReactNode } from 'react'
import type { Glyph } from './units.ts'

// A horse's head, and what its rider carries beside it.
const horse = (
  <path
    className="solid"
    fillRule="evenodd"
    d="M4.5 21H16c0-7-1-13-5.5-16L10 2.5 8 5C6 6.5 4 9.5 2 13l1.5 2 4-1.5c1 2.5-1 5-3 7.5ZM8 8.3a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z"
  />
)
const wheels = (
  <>
    <circle cx="7" cy="19" r="2" />
    <circle cx="17" cy="19" r="2" />
  </>
)

// One drawing for each kind of unit, not for each unit: the units of a tribe are
// told apart by what they fight with, and the name is there on hover.
const DRAWINGS: Record<Glyph, ReactNode> = {
  sword: (
    <>
      <path d="M20 4v3L9.5 17.5l-3-3L17 4Z" />
      <path d="m5 13 6 6M8 16l-4 4" />
    </>
  ),
  swords: (
    <>
      <path d="M4 4l13 13M14.5 19.5l5-5M17 17l3 3" />
      <path d="M20 4 7 17M4.5 14.5l5 5M7 17l-3 3" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7 3v5.5c0 4.5-3 8-7 9.5-4-1.5-7-5-7-9.5V6Z" />
      <path d="M12 7v10" />
    </>
  ),
  spear: (
    <>
      <path d="M4 20 15.5 8.5" />
      <path className="solid" d="M21 3l-2 8-6-6Z" />
    </>
  ),
  axe: (
    <>
      <path d="M5 20 16 6" />
      <path className="solid" d="M17 4.5l4.5 1.5c1 4-.5 7.5-4 9.5L13 9.5Z" />
    </>
  ),
  club: (
    <>
      <path d="M5 19l7-7" />
      <path d="M13 11l4.5-4.5" strokeWidth="6" />
    </>
  ),
  bow: (
    <>
      <path d="M7 3.5c10 2 10 15 0 17M7 3.5v17" />
      <path d="M3 12h17M17 9l3 3-3 3" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12C5 7.5 8.5 5.5 12 5.5s7 2 9.5 6.5c-2.5 4.5-6 6.5-9.5 6.5S5 16.5 2.5 12Z" />
      <circle className="solid" cx="12" cy="12" r="2.5" />
    </>
  ),
  horse: <g transform="translate(3.5)">{horse}</g>,
  horseShield: (
    <>
      {horse}
      <path className="solid" d="M17 8l3-1.2 3 1.2v3.5c0 2.2-1.2 4-3 5-1.8-1-3-2.8-3-5Z" />
    </>
  ),
  horseLance: (
    <>
      {horse}
      <path d="M20.5 8v13" />
      <path className="solid" d="M20.5 2.5 22.5 8h-4Z" />
    </>
  ),
  horseBow: (
    <>
      {horse}
      <path d="M19 5c4.5 3 4.5 11 0 14M19 5v14" />
    </>
  ),
  ram: (
    <>
      <path d="M6 17l6-12 6 12" />
      <path d="M3.5 11.5H19" strokeWidth="3.5" />
      <circle className="solid" cx="20" cy="11.5" r="2.5" />
      {wheels}
    </>
  ),
  catapult: (
    <>
      <path d="M9 17l3-6 3 6M5.5 14.5 19 5.5" />
      <circle className="solid" cx="19.5" cy="5" r="2.5" />
      <path className="solid" d="M3.5 13h4v4h-4Z" />
      {wheels}
    </>
  ),
  crown: <path d="M5 18 3.5 8l4.5 4 4-7 4 7 4.5-4L19 18ZM5 21h14" />,
  wagon: (
    <>
      <path d="M4 15v-4c0-6.5 16-6.5 16 0v4Z" />
      <circle cx="8" cy="18.5" r="2.5" />
      <circle cx="16" cy="18.5" r="2.5" />
    </>
  ),
  hero: (
    <path
      className="solid"
      d="M12 3.1l2.4 6.3 6.6.3-5.2 4.1 1.8 6.5-5.6-3.7-5.6 3.7 1.8-6.5L3 9.7l6.6-.3Z"
    />
  ),
}

export function UnitIcon({ glyph }: { glyph: Glyph }) {
  return (
    <svg className="unit-icon" viewBox="0 0 24 24" aria-hidden="true">
      {DRAWINGS[glyph]}
    </svg>
  )
}
