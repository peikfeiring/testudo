import type {
  IncomingAttack,
  OwnPlayer,
  ScoutKind,
  ScoutReport,
  SentReinforcement,
  VillageTroops,
} from '@testudo/parsers'

export type { ScoutKind }

// What the web UI sends to the backend after reading a game page that a member
// copied in the game and pasted into Testudo. The page itself stays in the
// browser. Every page names the account and its villages. The reinforcements on
// their way out of a village and the attacks on their way to it are there when the
// page showed any, which the rally point does. The troops that belong to villages
// are there when the page gave them, which the rally point does for its village and
// the village statistics do for all. What scouts found is there when the page was
// their report. A pasted page does not say which gameworld it is from, so
// that is the gameworld of the group it was pasted into.
export type Capture = {
  gameworld: string
  ownPlayer: OwnPlayer
  reinforcements?: SentReinforcement[]
  attacks?: IncomingAttack[]
  troops?: VillageTroops[]
  scoutReport?: ScoutReport
}

// The parts of a capture, by the name of the parser that reads each.
export type Parser =
  | 'ownPlayer'
  | 'outgoingReinforcements'
  | 'incomingAttacks'
  | 'villageTroops'
  | 'scoutReport'

// What became of a pasted scout report: posted in Discord for whoever asked for the
// village to be scouted, not posted because nobody asked, because what they asked
// for is the other kind of scouting or because the report is from before they
// asked, or not posted because Discord could not be reached, in which case the
// request stays open.
export type ScoutReportOutcome = 'posted' | 'not_asked' | 'other_kind' | 'too_old' | 'not_posted'

export type IngestResult =
  | {
      synced: true
      group: string
      account: string
      scoutReport?: ScoutReportOutcome
      // The calls that hold attacks from the page and wait for somebody to say how
      // much defense is needed.
      drafts?: number[]
      // Villages for which the page gave troops while leaving some out, where
      // troops are already kept. Those given replace those kept only if the player
      // says so.
      troopsToConfirm?: TroopsToConfirm[]
    }
  | { synced: false; reason: 'no_group' | 'account_not_on_map' }

// The troops kept for a village, wherever they are, with their crop upkeep and when
// a pasted page gave them. Partial: the page left some out, so the village has at
// least these.
export type KeptTroops = {
  units: Record<string, number>
  upkeep: number
  readAt: string
  partial: boolean
}

export type TroopsToConfirm = {
  // The village as Testudo numbers it, which is how the player's answer names it.
  villageId: number
  name: string
  x: number
  y: number
  kept: KeptTroops
  given: { units: Record<string, number>; upkeep: number }
}

// What the web UI sends when a parser could not read a pasted game page, so that a
// game update that breaks one is noticed. It names the page and carries nothing
// from it.
export type ParserFailure = {
  gameworld: string
  parser: string
  // What kind of page it was, by the names the page gives its own content, like
  // /build.buildRallyPoint. A pasted page has no address.
  page: string
  // The name of the error thrown, or 'malformed capture' when the parser ran but
  // the backend could not accept what it read.
  error: string
  // The day the web UI was built, and so which parsers it has.
  version: string
}

// A distinct parser failure with how often and when it was reported, for the owner.
export type ParserFailureReport = ParserFailure & {
  count: number
  firstSeenAt: string
  lastSeenAt: string
}

// A def call as the web UI and the Discord message show it. A draft is made from
// the attacks a pasted rally point showed, and nobody is told of it until somebody
// who may says how much defense is needed, which opens it.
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
  // The attacks on the village that a pasted rally point showed, first to land first.
  attacks: {
    x: number
    y: number
    // The village they come from, as the map import has it.
    village: { name: string; player: string } | null
    landingAt: string
  }[]
}

// A request to have a village scouted, as the dashboard lists it while it is open.
export type ScoutRequest = {
  id: number
  groupId: number
  x: number
  y: number
  kind: ScoutKind
  // From the map import, so null for a village founded since the last one.
  village: { name: string; player: string } | null
  note: string | null
  requestedBy: { userId: number; name: string }
  // Who said they will scout it. Null while nobody has.
  scout: { userId: number; name: string } | null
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
  // Where the bot posts scout reports.
  scoutChannelId: string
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
    // Travian accounts read from pasted pages. Population comes from the map import.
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
  // Villages of the group that had attacks on their way when a pasted page last
  // told of them, if that was within the last day. callId is the call in progress for
  // the village, if there is one.
  underAttack: {
    village: string
    x: number
    y: number
    account: string
    readAt: string
    callId: number | null
    // The attacks its rally point showed have all landed, and it is still listed
    // because a page marked it after they were read and before they landed. More
    // may have been sent in between, and only another page tells.
    landed: boolean
  }[]
  // Players the nightly map showed leaving the group's alliance, until a leader
  // marks each as handled. Only the group's def leaders and admins get it.
  departures?: {
    id: number
    player: string
    // The tag of the alliance the map shows them in now. Null: none.
    joined: string | null
    // No longer on the map at all, so the account was deleted.
    gone: boolean
    seenAt: string
    // Whoever plays the account in Testudo, by Discord name. Leaving the alliance
    // in the game takes nobody out of its Discord server or its group here.
    users: string[]
  }[]
  // The accounts the asking user plays in this group, with when each kind of thing
  // was last read from a pasted page for it. Null: never.
  mine: { account: string; captures: Record<CaptureKind, string | null> }[]
}

export type CaptureKind = 'villages'

// The troops of a group's accounts, village by village. A member gets the accounts
// they play. Def leaders and admins get every account in the group.
export type GroupTroops = {
  accounts: {
    account: string
    // The asking user plays this account.
    mine: boolean
    villages: {
      name: string
      x: number
      y: number
      // Null: never read.
      troops: KeptTroops | null
    }[]
  }[]
}

// How strong the troops kept for a group's villages are, day by day, for its def
// leaders and admins: the attack and the two defense values the game gives each
// unit, added up. A village counts from the day a page first gave its troops, with
// the troops last kept for it by each day.
export type GroupForce = {
  days: {
    // The day in UTC, as 2026-12-17.
    day: string
    attack: number
    defenseInfantry: number
    defenseCavalry: number
    // How many villages the figures rest on.
    villages: number
  }[]
}

// What the inactive finder found: villages near a place whose player has not grown
// for some days, nearest first.
export type InactiveVillages = {
  // For how many whole days Testudo has followed the populations on the gameworld.
  // Nobody can be known to have stood still for longer than that.
  watchedDays: number
  villages: {
    x: number
    y: number
    name: string
    player: string
    alliance: string | null
    population: number
    // Of all the player's villages together.
    playerPopulation: number
    // In fields, in a straight line.
    distance: number
    // Whole days since the player's population last grew.
    inactiveDays: number
  }[]
}
