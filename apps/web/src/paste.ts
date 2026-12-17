import {
  parseIncomingAttacks,
  parseOutgoingReinforcements,
  parseOwnPlayer,
  parseRallyPointTroops,
  parseScoutReport,
  parseVillageStatisticsTroops,
} from '@testudo/parsers'
import type { Capture, IngestResult, Parser, ParserFailure } from '@testudo/protocol'

// Set by the build: the day the web UI, and with it the parsers, was built.
declare const __BUILD_DAY__: string

export type Pasted =
  // Not a game page, or one without an account on it, such as the login page.
  | { outcome: 'not_a_page' }
  | { outcome: 'unreadable' }
  | { outcome: 'not_sent' }
  | {
      outcome: 'sent'
      account: string
      result: IngestResult
      villages: number
      reinforcements: number
      attacks: number
      // The account was read but the troops on the page were not.
      troopsUnread: boolean
      // Nor were the attacks on their way to the village.
      attacksUnread: boolean
      // For how many villages the page gave the troops that belong to them, and
      // whether it could not be read for them.
      troopVillages: number
      villageTroopsUnread: boolean
      // The page left some of a village's troops out, so fewer were counted than it has.
      villageTroopsPartial: boolean
      // Nor was the scout report that the page is.
      scoutReportUnread: boolean
    }

const post = (path: string, body: unknown) =>
  fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null)

// Reads a game page that a member copied in the game and pasted here, and sends
// what it holds to the backend. The page is read in this browser and never leaves
// it. DOMParser builds a document that runs and loads nothing from what was pasted.
export async function sendPastedPage(html: string, gameworld: string): Promise<Pasted> {
  const document = new DOMParser().parseFromString(html, 'text/html')
  const page = `/${[...(document.querySelector('#content')?.classList ?? [])].join('.')}`
    .replace(/[^\w./-]/g, '')
    .slice(0, 100)
  const report = (parser: Parser, error: string) => {
    const failure: ParserFailure = { gameworld, parser, page, error, version: __BUILD_DAY__ }
    return post('/api/ingest/failures', failure)
  }
  // Only an error's name is reported: its message can quote the page.
  const read = async <T>(parser: Parser, parse: () => T) => {
    try {
      return parse()
    } catch (error) {
      await report(parser, error instanceof Error ? error.name : 'Error')
      return undefined
    }
  }

  const ownPlayer = await read('ownPlayer', () => parseOwnPlayer(document))
  if (ownPlayer === undefined) return { outcome: 'unreadable' }
  if (ownPlayer === null) return { outcome: 'not_a_page' }
  const capture: Capture = { gameworld, ownPlayer }
  // What one parser cannot read does not keep back what the other did.
  const reinforcements = await read('outgoingReinforcements', () =>
    parseOutgoingReinforcements(document),
  )
  if (reinforcements?.length) capture.reinforcements = reinforcements
  const attacks = await read('incomingAttacks', () => parseIncomingAttacks(document))
  if (attacks?.length) capture.attacks = attacks
  // Two pages give the troops of villages, and no page is both.
  const troops = await read('villageTroops', () => {
    const ofOne = parseRallyPointTroops(document)
    return [...parseVillageStatisticsTroops(document), ...(ofOne ? [ofOne] : [])]
  })
  if (troops?.length) capture.troops = troops
  const scoutReport = await read('scoutReport', () => parseScoutReport(document))
  if (scoutReport) capture.scoutReport = scoutReport

  const res = await post('/api/ingest', capture)
  // A parser ran, but what it read is not a capture: the page has changed under it.
  // The backend says which parser's part it could not accept.
  if (res?.status === 400) {
    const { parser }: { parser: Parser } = await res.json()
    await report(parser, 'malformed capture')
    return { outcome: 'unreadable' }
  }
  if (!res?.ok) return { outcome: 'not_sent' }
  return {
    outcome: 'sent',
    account: ownPlayer.name,
    result: await res.json(),
    villages: ownPlayer.villages.length,
    reinforcements: reinforcements?.length ?? 0,
    attacks: attacks?.length ?? 0,
    troopsUnread: reinforcements === undefined,
    attacksUnread: attacks === undefined,
    troopVillages: troops?.length ?? 0,
    villageTroopsUnread: troops === undefined,
    villageTroopsPartial: troops?.some((village) => village.partial) ?? false,
    scoutReportUnread: scoutReport === undefined,
  }
}
