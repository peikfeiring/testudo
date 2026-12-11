import type { ScoutReport } from '@testudo/parsers'
import type { ScoutRequest } from '@testudo/protocol'
import { escapeMarkdown, type APIEmbed } from 'discord.js'
import { BOTTLE } from './call-message.ts'

const amount = (count: number) => count.toLocaleString('en')

// The Discord message that answers a scouting request with what the scouts found.
export function scoutReportMessage(
  request: ScoutRequest,
  report: ScoutReport,
  scoutedBy: string,
): { embeds: APIEmbed[] } {
  const { resources } = report
  const troops = report.troops
    .map(
      ({ unit, count, lost }) =>
        `${amount(count)} ${escapeMarkdown(unit)}${lost > 0 ? ` (${amount(lost)} lost)` : ''}`,
    )
    .join(', ')
  const lines = [
    request.village && `Village of ${escapeMarkdown(request.village.player)}`,
    `**Troops:** ${troops || 'none'}`,
    `**Resources:** ${amount(resources.lumber)} lumber, ${amount(resources.clay)} clay, ` +
      `${amount(resources.iron)} iron, ${amount(resources.crop)} crop`,
    `**Cranny:** hides ${amount(report.cranny)} of each`,
    `**Scouts:** ${amount(report.scouts.sent)} sent, ${amount(report.scouts.lost)} lost`,
    request.note && `> ${escapeMarkdown(request.note.replace(/\s+/g, ' '))}`,
  ]
  return {
    embeds: [
      {
        title: `Scouted: ${escapeMarkdown(`${request.village?.name ?? 'Unknown village'} (${request.x}|${request.y})`)}`,
        description: lines.filter(Boolean).join('\n'),
        color: BOTTLE,
        // The report's time is in the scout's own time zone, which is not known here.
        footer: { text: `Scouted by ${scoutedBy}. Their report is dated ${report.at}` },
      },
    ],
  }
}
