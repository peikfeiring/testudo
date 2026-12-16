import type { DefCall } from '@testudo/protocol'
import { expect, test } from 'vitest'
import { callMessage } from './call-message.ts'
import { env } from './env.ts'

const landingAt = '2026-12-03T18:30:05.000Z'
const landing = Date.parse(landingAt) / 1000
const call = (changes: Partial<DefCall> = {}): DefCall => ({
  id: 7,
  groupId: 1,
  status: 'open',
  x: 12,
  y: -34,
  village: { name: 'Stonehold', player: 'Bera' },
  landingAt,
  upkeepNeeded: 12000,
  upkeepSent: { verified: 4200, unverified: 3100 },
  note: null,
  createdBy: 'bera',
  reinforcements: [],
  pledges: [],
  attacks: [],
  ...changes,
})
const buttons = (message: ReturnType<typeof callMessage>) =>
  message.components.map((row) =>
    row.components.map((button) => ('custom_id' in button ? button.custom_id : 'url' in button && button.url)),
  )

test('an open call shows target, landing time in Discord timestamps, progress and who answered', () => {
  const [embed] = callMessage(
    call({
      note: 'Rams from the north',
      pledges: [
        { userId: 1, user: 'edda', response: 'sending' },
        { userId: 2, user: 'falk', response: 'cant_help' },
        { userId: 3, user: 'gro', response: 'sending' },
      ],
    }),
  ).embeds

  expect(embed!.title).toBe('Defend Stonehold (12|-34)')
  expect(embed!.description!.split('\n')).toEqual([
    'Village of Bera',
    `Lands <t:${landing}:R>, at <t:${landing}:T> on <t:${landing}:D>`,
    '▰▰▰▰▰▰▱▱▱▱ **7,300 of 12,000** crop upkeep sent, 3,100 unverified',
    '> Rams from the north',
    'Sending: edda, gro',
    "Can't help: falk",
  ])
  expect(embed!.footer).toEqual({ text: 'Called by bera' })
})

test('an open call carries the buttons, each naming the call and what it does', () => {
  expect(buttons(callMessage(call()))).toEqual([
    ['call:7:sending', 'call:7:cant_help', 'call:7:sent'],
    ['call:7:cancel', `${env.webUrl}/calls/7`],
  ])
})

test('a filled call says so and never shows more than a full wall', () => {
  const [embed] = callMessage(call({ upkeepSent: { verified: 20000, unverified: 0 } })).embeds
  expect(embed!.description).toContain('▰▰▰▰▰▰▰▰▰▰ **20,000 of 12,000** crop upkeep sent · filled')
})

test.each([
  ['landed', 'Landed: Stonehold (12|-34)', `Landed at <t:${landing}:T> on <t:${landing}:D>`],
  ['cancelled', 'Cancelled: Stonehold (12|-34)', 'The call was cancelled.'],
] as const)('a %s call keeps its result and loses its buttons', (status, title, line) => {
  const message = callMessage(call({ status }))
  expect(message.embeds[0]!.title).toBe(title)
  expect(message.embeds[0]!.description).toContain(line)
  expect(message.embeds[0]!.description).toContain('**7,300 of 12,000**')
  expect(buttons(message)).toEqual([[`${env.webUrl}/calls/7`]])
})

test('names and notes cannot change how the message is formatted', () => {
  const [embed] = callMessage(
    call({
      village: { name: '**Loud**', player: '_sly_' },
      note: 'first line\n# second line',
      pledges: [{ userId: 1, user: 'a_b_c', response: 'sending' }],
    }),
  ).embeds
  expect(embed!.title).toBe('Defend \\*\\*Loud\\*\\* (12|-34)')
  expect(embed!.description).toContain('Village of \\_sly\\_')
  expect(embed!.description).toContain('> first line # second line')
  expect(embed!.description).toContain('Sending: a\\_b\\_c')
})

test('a village that is not on the map is still named by its coordinates', () => {
  const [embed] = callMessage(call({ village: null })).embeds
  expect(embed!.title).toBe('Defend Unknown village (12|-34)')
  expect(embed!.description).not.toContain('Village of')
})
