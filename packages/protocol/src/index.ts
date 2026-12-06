import type { OwnPlayer, SentReinforcement } from '@testudo/parsers'

// Pairing messages, exchanged with window.postMessage on the web UI's own pages.
// The web UI sends one without a token to ask the extension to announce itself.
export type WebMessage = { from: 'testudo-web'; token?: string }
export type ExtensionMessage = { from: 'testudo-extension'; paired: boolean }

// What the extension sends to the backend after reading a game page. Every page
// names the account and its villages. The reinforcements on their way out of a
// village are there when the page showed any, which the rally point does.
export type Capture = {
  gameworld: string
  ownPlayer: OwnPlayer
  reinforcements?: SentReinforcement[]
}

// The parts of a capture, by the name of the parser that reads each.
export type Parser = 'ownPlayer' | 'outgoingReinforcements'

export type IngestResult =
  | { synced: true; group: string; account: string }
  | { synced: false; reason: 'no_group' | 'account_not_on_map' }

// What the extension sends when a parser could not read a game page, so that a game
// update that breaks one is noticed. It names the page and carries nothing from it.
export type ParserFailure = {
  gameworld: string
  parser: string
  // The path of the game page, like /dorf1.php.
  page: string
  // The name of the error thrown, or 'malformed capture' when the parser ran but
  // the backend could not accept what it read.
  error: string
  // Of the extension, and so of the parsers built into it.
  version: string
}

// A distinct parser failure with how often and when it was reported, for the owner.
export type ParserFailureReport = ParserFailure & {
  count: number
  firstSeenAt: string
  lastSeenAt: string
}

// A def call as the web UI and the Discord message show it.
export type DefCall = {
  id: number
  groupId: number
  status: 'draft' | 'open' | 'landed' | 'cancelled'
  x: number
  y: number
  // From the map import, so null for a village founded since the last one.
  village: { name: string; player: string } | null
  landingAt: string
  upkeepNeeded: number | null
  upkeepSent: { verified: number; unverified: number }
  note: string | null
  createdBy: string | null
  reinforcements: {
    id: number
    userId: number
    sender: string
    upkeep: number
    verified: boolean
  }[]
  pledges: { userId: number; user: string; response: 'sending' | 'cant_help' }[]
}

export type Role = 'member' | 'def_leader' | 'admin'

// What a group's admins see on its settings page.
export type GroupSettings = {
  // The Travian alliance the group is linked to, and those on the gameworld's map
  // to choose from.
  allianceId: number | null
  alliances: { id: number; tag: string; players: number }[]
  // Where the bot posts new def calls, and how many fields from the attacked village
  // a defender's village may be for them to be pinged.
  defChannelId: string
  pingDistance: number
  // The text channels of the group's Discord server. Null while the bot cannot see it.
  channels: { id: string; name: string }[] | null
  // Everyone in the group who has signed in or answered a call.
  people: {
    userId: number
    name: string
    discordRole: Role
    // Added by an admin by hand. The higher of the two roles counts.
    givenRole: 'def_leader' | 'admin' | null
    // Pinged about attacks near their villages.
    defender: boolean
  }[]
}

// How much of a group Testudo knows about, for the dashboard.
export type GroupStatus = {
  // Who has joined and who is missing. Only the group's def leaders and admins get it.
  coverage?: {
    // People in the group who have signed in or answered a call.
    members: number
    // Travian accounts synced by the extension. Population comes from the map import.
    accounts: { name: string; villages: number; population: number }[]
    // The alliance an admin linked the group to, as the map shows it. Null until one
    // is chosen, and again if the alliance is gone from the map.
    alliance: {
      id: number
      tag: string
      players: number
      villages: number
      population: number
      // Players of the alliance whose account is synced.
      syncedPlayers: number
    } | null
  }
  // Villages of the group that had attacks on their way when the extension last
  // read them, if that was within the last day. callId is the call in progress for
  // the village, if there is one.
  underAttack: {
    village: string
    x: number
    y: number
    account: string
    attacks: number
    readAt: string
    callId: number | null
  }[]
  // The accounts the asking user plays in this group, with when the extension last
  // read each kind of thing from the game for it. Null: never.
  mine: { account: string; captures: Record<CaptureKind, string | null> }[]
}

export type CaptureKind = 'villages'
