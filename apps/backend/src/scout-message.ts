import type { ScoutReport } from '@testudo/parsers'
import type { ScoutRequest } from '@testudo/protocol'
import { ButtonStyle, ComponentType, escapeMarkdown, type APIEmbed } from 'discord.js'
import { BOTTLE, type CallMessage } from './call-message.ts'
import { env } from './env.ts'

const amount = (count: number) => count.toLocaleString('en')
const place = (request: ScoutRequest) =>
  escapeMarkdown(`${request.village?.name ?? 'Unknown village'} (${request.x}|${request.y})`)
const noteOf = (request: ScoutRequest) =>
  request.note && `> ${escapeMarkdown(request.note.replace(/\s+/g, ' '))}`

// The Discord message that tells the group about a new scouting request. Saying
// "I'll scout it" is done on the dashboard, which the button opens.
export function scoutRequestMessage(request: ScoutRequest): CallMessage {
  const lines = [
    request.village && `Village of ${escapeMarkdown(request.village.player)}`,
    `**To scout:** troops and ${request.kind}`,
    noteOf(request),
  ]
  return {
    embeds: [
      {
        title: `Scouting wanted: ${place(request)}`,
        description: lines.filter(Boolean).join('\n'),
        color: BOTTLE,
        footer: { text: `Asked by ${request.requestedBy.name}` },
      },
    ],
    components: [
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Link,
            label: 'Open in Testudo',
            url: `${env.webUrl}/groups/${request.groupId}`,
          },
        ],
      },
    ],
  }
}

// The Discord message that answers a scouting request with what the scouts found.
// The time is a Discord timestamp, which every reader sees in their own time zone.
export function scoutReportMessage(
  request: ScoutRequest,
  report: ScoutReport,
  scoutedBy: string,
): { embeds: APIEmbed[] } {
  const troops = report.troops
    .map(
      ({ unit, count, lost }) =>
        `${amount(count)} ${escapeMarkdown(unit)}${lost > 0 ? ` (${amount(lost)} lost)` : ''}`,
    )
    .join(', ')
  const at = Math.floor(Date.parse(report.at) / 1000)
  const lines = [
    request.village && `Village of ${escapeMarkdown(request.village.player)}`,
    `Scouted <t:${at}:R>, at <t:${at}:T> on <t:${at}:D>`,
    `**Troops:** ${troops || 'none'}`,
    ...(report.kind === 'defenses'
      ? [`**Defenses:** ${report.buildings.map((building) => escapeMarkdown(building)).join(', ')}`]
      : [
          `**Resources:** ${amount(report.resources.lumber)} lumber, ${amount(report.resources.clay)} clay, ` +
            `${amount(report.resources.iron)} iron, ${amount(report.resources.crop)} crop`,
          `**Cranny:** hides ${amount(report.cranny)} of each`,
        ]),
    `**Scouts:** ${amount(report.scouts.sent)} sent, ${amount(report.scouts.lost)} lost`,
    noteOf(request),
  ]
  return {
    embeds: [
      {
        title: `Scouted: ${place(request)}`,
        description: lines.filter(Boolean).join('\n'),
        color: BOTTLE,
        footer: { text: `Scouted by ${scoutedBy}` },
      },
    ],
  }
}
