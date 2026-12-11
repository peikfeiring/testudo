import type { DefCall } from '@testudo/protocol'
import {
  ButtonStyle,
  ComponentType,
  escapeMarkdown,
  type APIActionRowComponent,
  type APIButtonComponent,
  type APIEmbed,
} from 'discord.js'
import { env } from './env.ts'

export type CallMessage = {
  embeds: APIEmbed[]
  components: APIActionRowComponent<APIButtonComponent>[]
}

export const CALL_ACTIONS = ['sending', 'cant_help', 'sent', 'cancel'] as const
export type CallAction = (typeof CALL_ACTIONS)[number]

type ActionStyle =
  | ButtonStyle.Primary
  | ButtonStyle.Secondary
  | ButtonStyle.Success
  | ButtonStyle.Danger

const SHIELDS = 10
const MADDER = 0xa3271d
export const BOTTLE = 0x1e4a3a
const MUTED = 0x536259

const amount = (upkeep: number) => upkeep.toLocaleString('en')

export const callPlace = (call: DefCall) =>
  `${call.village?.name ?? 'Unknown village'} (${call.x}|${call.y})`

// The one Discord message of a call, as it should look right now. Times are Discord
// timestamps, which every reader sees in their own time zone.
export function callMessage(call: DefCall): CallMessage {
  const place = escapeMarkdown(callPlace(call))
  const landing = Math.floor(Date.parse(call.landingAt) / 1000)
  const needed = call.upkeepNeeded ?? 0
  const sent = call.upkeepSent.verified + call.upkeepSent.unverified
  const filled = needed > 0 && sent >= needed
  const locked = needed > 0 ? Math.min(SHIELDS, Math.floor((sent / needed) * SHIELDS)) : 0
  const open = call.status === 'open'
  const answered = (response: 'sending' | 'cant_help') =>
    call.pledges
      .filter((pledge) => pledge.response === response)
      .map((pledge) => escapeMarkdown(pledge.user))
      .join(', ')
  const sending = answered('sending')
  const cantHelp = answered('cant_help')

  const lines = [
    call.village && `Village of ${escapeMarkdown(call.village.player)}`,
    open
      ? `Lands <t:${landing}:R>, at <t:${landing}:T> on <t:${landing}:D>`
      : call.status === 'landed'
        ? `Landed at <t:${landing}:T> on <t:${landing}:D>`
        : 'The call was cancelled.',
    `${'▰'.repeat(locked)}${'▱'.repeat(SHIELDS - locked)} ` +
      `**${amount(sent)} of ${amount(needed)}** crop upkeep sent` +
      (call.upkeepSent.unverified > 0 ? `, ${amount(call.upkeepSent.unverified)} unverified` : '') +
      (filled ? ' · filled' : ''),
    call.note && `> ${escapeMarkdown(call.note.replace(/\s+/g, ' '))}`,
    sending && `Sending: ${sending}`,
    cantHelp && `Can't help: ${cantHelp}`,
  ]

  const button = (action: CallAction, label: string, style: ActionStyle): APIButtonComponent => ({
    type: ComponentType.Button,
    custom_id: `call:${call.id}:${action}`,
    label,
    style,
  })
  const details: APIButtonComponent = {
    type: ComponentType.Button,
    style: ButtonStyle.Link,
    label: 'Details',
    url: `${env.webUrl}/calls/${call.id}`,
  }
  const row = (components: APIButtonComponent[]) => ({
    type: ComponentType.ActionRow as const,
    components,
  })

  return {
    embeds: [
      {
        title: `${open ? 'Defend' : call.status === 'landed' ? 'Landed:' : 'Cancelled:'} ${place}`,
        description: lines.filter(Boolean).join('\n'),
        color: !open ? MUTED : filled ? BOTTLE : MADDER,
        footer: call.createdBy ? { text: `Called by ${call.createdBy}` } : undefined,
      },
    ],
    components: open
      ? [
          row([
            button('sending', "I'm sending", ButtonStyle.Success),
            button('cant_help', "Can't help", ButtonStyle.Secondary),
            button('sent', 'Log sent troops', ButtonStyle.Primary),
          ]),
          row([button('cancel', 'Cancel call', ButtonStyle.Danger), details]),
        ]
      : [row([details])],
  }
}
