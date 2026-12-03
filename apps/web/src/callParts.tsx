import type { DefCall } from '@testudo/protocol'
import { useEffect, useState } from 'react'

export const amount = (upkeep: number) => upkeep.toLocaleString('en')

export const coordinates = (call: { x: number; y: number }) => `(${call.x}|${call.y})`

export const sentTotal = (call: DefCall) => call.upkeepSent.verified + call.upkeepSent.unverified

const isFilled = (call: DefCall) =>
  call.upkeepNeeded !== null && sentTotal(call) >= call.upkeepNeeded

function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return now
}

// Counts down the way the rally point does: 1:23:45.
export function Countdown({ to }: { to: string }) {
  const seconds = Math.max(0, Math.round((Date.parse(to) - useNow()) / 1000))
  const pad = (value: number) => String(value).padStart(2, '0')
  return (
    <time dateTime={to}>
      {Math.floor(seconds / 3600)}:{pad(Math.floor(seconds / 60) % 60)}:{pad(seconds % 60)}
    </time>
  )
}

const SHIELDS = 10

// Progress as a shield wall: each shield is a tenth of the whole. What is certain
// stands solid, what is only claimed stands hatched, and the rest is still a gap.
export function Wall({ solid, hatched = 0, of }: { solid: number; hatched?: number; of: number }) {
  const locked = (part: number) => (of > 0 ? Math.min(SHIELDS, Math.floor((part / of) * SHIELDS)) : 0)
  const certain = locked(solid)
  const all = locked(solid + hatched)
  return (
    <span className="wall" aria-hidden="true">
      {Array.from({ length: SHIELDS }, (_, index) => (
        <i key={index} data-state={index < certain ? 'verified' : index < all ? 'unverified' : 'gap'} />
      ))}
    </span>
  )
}

export function Progress({ call }: { call: DefCall }) {
  const sending = call.pledges.filter((pledge) => pledge.response === 'sending').length
  return (
    <span className="progress">
      <Wall
        solid={call.upkeepSent.verified}
        hatched={call.upkeepSent.unverified}
        of={call.upkeepNeeded ?? 0}
      />
      <span className="progress-text">
        {amount(sentTotal(call))} of {amount(call.upkeepNeeded ?? 0)} sent
        {call.upkeepSent.unverified > 0 && `, ${amount(call.upkeepSent.unverified)} unverified`}
      </span>
      {isFilled(call) && <span className="tag">Filled</span>}
      {sending > 0 && <span className="tag">{sending} sending</span>}
      {call.status === 'open' && sending === 0 && sentTotal(call) === 0 && (
        <span className="tag" data-alarm="true">
          No answer yet
        </span>
      )}
    </span>
  )
}
