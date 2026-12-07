import type { CaptureKind, GroupStatus } from '@testudo/protocol'
import type { Shield } from './Formation.tsx'

const FRESH_MS = 24 * 60 * 60 * 1000

// Everything the extension reads from the game, each of which has to be fresh for
// a member to be all set. A new kind of capture is a new line here.
const CAPTURES: { kind: CaptureKind; name: string; what: string }[] = [
  { kind: 'villages', name: 'Villages', what: 'village list' },
]

export type Check = Shield & { advice?: string }

export function span(ms: number) {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'under a minute'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours} h`
  return `${Math.floor(hours / 24)} days`
}

// What a member needs in place for Testudo to be of use to their group: the
// extension connected, and nothing it reads for their accounts older than a day.
export function readiness(
  extensionConnected: boolean,
  mine: GroupStatus['mine'],
  now: number,
): Check[] {
  const checks: Check[] = [
    {
      name: 'Extension',
      state: extensionConnected ? 'connected' : 'not connected',
      locked: extensionConnected,
      advice: extensionConnected
        ? undefined
        : 'The Testudo extension is not connected in this browser. Install it and this page notices it by itself.',
    },
  ]
  for (const { kind, name, what } of CAPTURES) {
    const unread = mine.find((account) => account.captures[kind] === null)
    const [oldest] = mine
      .map((account) => ({ account: account.account, at: Date.parse(account.captures[kind] ?? '') }))
      .sort((a, b) => a.at - b.at)
    if (!oldest || unread) {
      const whose = unread ? `The ${what} of ${unread.account}` : `Your ${what}`
      checks.push({
        name,
        state: 'not read yet',
        locked: false,
        advice: `${whose} has not been read yet. Open the game, click the Testudo extension and press Send this page.`,
      })
      continue
    }
    const age = now - oldest.at
    checks.push(
      age < FRESH_MS
        ? { name, state: `read ${span(age)} ago`, locked: true }
        : {
            name,
            state: `${span(age)} old`,
            locked: false,
            advice: `The ${what} of ${oldest.account} was last read ${span(age)} ago. Open the game, click the Testudo extension and press Send this page.`,
          },
    )
  }
  return checks
}
