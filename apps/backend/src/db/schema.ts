import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core'

const id = () => bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity()
const ref = () => bigint({ mode: 'number' })
const instant = () => timestamp({ withTimezone: true })

export const gameworlds = pgTable('gameworlds', {
  id: id(),
  host: text().notNull().unique(),
  speed: smallint().notNull(),
  startedOn: date(),
  mapImportedAt: instant(),
})

// Villages are referenced by coordinates everywhere, never by a key into this table:
// the public map export lags the game by up to a day, so a village can be attacked
// or reinforced before it appears here.
export const mapVillages = pgTable(
  'map_villages',
  {
    gameworldId: ref()
      .notNull()
      .references(() => gameworlds.id, { onDelete: 'cascade' }),
    x: smallint().notNull(),
    y: smallint().notNull(),
    name: text().notNull(),
    travianPlayerId: integer().notNull(),
    playerName: text().notNull(),
    travianAllianceId: integer(),
    allianceTag: text(),
    population: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.gameworldId, t.x, t.y] })],
)

// When a player last grew, which the inactive finder works from. A player who is
// building grows, so one whose population has stood still or shrunk for days is
// taken to be inactive.
export const mapPlayers = pgTable(
  'map_players',
  {
    gameworldId: ref()
      .notNull()
      .references(() => gameworlds.id, { onDelete: 'cascade' }),
    travianPlayerId: integer().notNull(),
    // Of all the player's villages together, on the last map.
    population: integer().notNull(),
    // The import that last found the player larger than the one before it did. For
    // a player seen for the first time, that import.
    grewAt: instant().notNull().defaultNow(),
    firstSeenAt: instant().notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.gameworldId, t.travianPlayerId] })],
)

// What every player on the map had on one night, kept for as long as the gameworld
// is. The map itself is replaced whole by every import, so this is where its past
// is. An alliance's night is the sum of its players' rows.
export const mapPlayerDays = pgTable(
  'map_player_days',
  {
    gameworldId: ref()
      .notNull()
      .references(() => gameworlds.id, { onDelete: 'cascade' }),
    travianPlayerId: integer().notNull(),
    // The day of the import, in UTC.
    day: date().notNull(),
    // The tag is kept beside the id because an alliance that has disbanded is on no
    // later map to look its tag up on.
    travianAllianceId: integer(),
    allianceTag: text(),
    population: integer().notNull(),
    villages: smallint().notNull(),
  },
  (t) => [primaryKey({ columns: [t.gameworldId, t.travianPlayerId, t.day] })],
)

export const users = pgTable('users', {
  id: id(),
  discordUserId: text().notNull().unique(),
  discordUsername: text().notNull(),
  createdAt: instant().notNull().defaultNow(),
  membershipsSyncedAt: instant(),
  canCreateGroups: boolean().notNull().default(false),
})

export const sessions = pgTable('sessions', {
  // SHA-256 of the cookie value, so a leaked table cannot be replayed as cookies.
  id: text().primaryKey(),
  userId: ref()
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: instant().notNull(),
})

export const groups = pgTable(
  'groups',
  {
    id: id(),
    gameworldId: ref()
      .notNull()
      .references(() => gameworlds.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    discordGuildId: text().notNull(),
    defChannelId: text().notNull(),
    // A new call pings the defenders who have a village within this many fields of
    // the attacked one.
    pingDistance: smallint().notNull().default(30),
    scoutChannelId: text().notNull(),
    // The Travian alliance the group plays as, chosen by an admin. Its size on the
    // map is what "how much of the alliance uses Testudo" is measured against.
    travianAllianceId: integer(),
  },
  (t) => [
    unique().on(t.discordGuildId, t.gameworldId),
    unique('groups_id_gameworld').on(t.id, t.gameworldId),
  ],
)

const groupId = () =>
  ref()
    .notNull()
    .references(() => groups.id, { onDelete: 'cascade' })

export const membershipRole = pgEnum('membership_role', ['member', 'def_leader', 'admin'])

export const memberships = pgTable(
  'memberships',
  {
    groupId: ref().notNull(),
    // Repeated from the group so the database itself can refuse a second group on
    // the same gameworld: one member's data must never have two alliances to go to.
    gameworldId: ref().notNull(),
    userId: ref()
      .notNull()
      .references(() => users.id),
    // What Discord gives them, brought up to date by every sync: admin to whoever can
    // manage the group's Discord server, member to everyone else.
    role: membershipRole().notNull(),
    // What an admin of the group added by hand. The higher of the two counts, so
    // read a member's role with roleOf and not from either column.
    givenRole: membershipRole(),
    // Marked by an admin as somebody to ping about attacks near their villages.
    defender: boolean().notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.groupId, t.userId] }),
    unique('memberships_one_group_per_gameworld').on(t.userId, t.gameworldId),
    foreignKey({
      name: 'memberships_group',
      columns: [t.groupId, t.gameworldId],
      foreignColumns: [groups.id, groups.gameworldId],
    }).onDelete('cascade'),
  ],
)

export const accounts = pgTable(
  'accounts',
  {
    id: id(),
    groupId: groupId(),
    travianPlayerId: integer().notNull(),
    name: text().notNull(),
    // When this account's village list was last read from a pasted game page.
    villagesCapturedAt: instant(),
  },
  (t) => [unique().on(t.groupId, t.travianPlayerId)],
)

export const accountUsers = pgTable(
  'account_users',
  {
    groupId: groupId(),
    accountId: ref()
      .notNull()
      .references(() => accounts.id),
    userId: ref()
      .notNull()
      .references(() => users.id),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.userId] })],
)

export const villages = pgTable(
  'villages',
  {
    id: id(),
    groupId: groupId(),
    accountId: ref()
      .notNull()
      .references(() => accounts.id),
    travianVillageId: integer().notNull(),
    name: text().notNull(),
    x: smallint().notNull(),
    y: smallint().notNull(),
    // Whether the village list on the last pasted page marked the village as under
    // attack, and when that page was pasted. The list says that attacks are on
    // their way and not how many. An attack that has landed stays marked until the
    // player next pastes a page, so the mark means nothing without its age.
    underAttack: boolean().notNull().default(false),
    attacksReadAt: instant(),
    // When the attacks themselves were last read, from the village's own rally
    // point. A mark read later than this may stand for attacks not seen here.
    attackListReadAt: instant(),
    // The troops that belong to the village, wherever they are, by the game's names
    // for its units, and when a pasted page last gave them. Null: never read.
    // Partial: the page left some of them out, so the village has at least these.
    troops: jsonb().$type<Record<string, number>>(),
    troopsReadAt: instant(),
    troopsPartial: boolean().notNull().default(false),
  },
  (t) => [unique().on(t.accountId, t.travianVillageId)],
)

// The troops kept for a village on each day, in UTC, that a pasted page gave them:
// what stood at the end of that day. This is what shows how a group's force changes.
// A village that is lost takes its days with it.
export const villageTroopDays = pgTable(
  'village_troop_days',
  {
    groupId: groupId(),
    villageId: ref()
      .notNull()
      .references(() => villages.id, { onDelete: 'cascade' }),
    day: date().notNull(),
    troops: jsonb().$type<Record<string, number>>().notNull(),
    partial: boolean().notNull(),
  },
  (t) => [primaryKey({ columns: [t.villageId, t.day] })],
)

export const captures = pgTable('captures', {
  id: id(),
  groupId: groupId(),
  accountId: ref()
    .notNull()
    .references(() => accounts.id),
  userId: ref()
    .notNull()
    .references(() => users.id),
  pageType: text().notNull(),
  parserVersion: text().notNull(),
  payload: jsonb().notNull(),
  capturedAt: instant().notNull().defaultNow(),
})

// A call is filled when the upkeep sent reaches the upkeep needed. That is worked out
// from its reinforcements and never stored, so the two cannot disagree.
export const defCallStatus = pgEnum('def_call_status', ['draft', 'open', 'landed', 'cancelled'])

export const defCalls = pgTable(
  'def_calls',
  {
    id: id(),
    groupId: groupId(),
    targetX: smallint().notNull(),
    targetY: smallint().notNull(),
    landingAt: instant().notNull(),
    upkeepNeeded: integer(),
    note: text(),
    status: defCallStatus().notNull().default('draft'),
    // Where the call's message was posted. The group's def channel can change while
    // the call is open, and the message stays where it is.
    discordChannelId: text(),
    discordMessageId: text(),
    createdByUserId: ref().references(() => users.id),
    createdAt: instant().notNull().defaultNow(),
  },
  (t) => [
    // Sent troops are matched to a call by the village they are going to, so a
    // village has at most one call in progress.
    uniqueIndex('def_calls_one_in_progress_per_target')
      .on(t.groupId, t.targetX, t.targetY)
      .where(sql`${t.status} in ('draft', 'open')`),
  ],
)

export const incomingAttacks = pgTable(
  'incoming_attacks',
  {
    id: id(),
    groupId: groupId(),
    defCallId: ref()
      .notNull()
      .references(() => defCalls.id),
    targetX: smallint().notNull(),
    targetY: smallint().notNull(),
    originX: smallint().notNull(),
    originY: smallint().notNull(),
    landingAt: instant().notNull(),
    // Several waves from one village can land on the same second, and the game
    // gives them no id. The position among otherwise identical rows tells them apart.
    wave: smallint().notNull(),
    firstSeenAt: instant().notNull().defaultNow(),
  },
  (t) => [
    unique('incoming_attacks_dedup').on(
      t.groupId,
      t.targetX,
      t.targetY,
      t.originX,
      t.originY,
      t.landingAt,
      t.wave,
    ),
  ],
)

export const pledgeResponse = pgEnum('pledge_response', ['sending', 'cant_help'])

export const pledges = pgTable(
  'pledges',
  {
    groupId: groupId(),
    defCallId: ref()
      .notNull()
      .references(() => defCalls.id),
    userId: ref()
      .notNull()
      .references(() => users.id),
    response: pledgeResponse().notNull(),
    createdAt: instant().notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.defCallId, t.userId] })],
)

export const reinforcements = pgTable(
  'reinforcements',
  {
    id: id(),
    groupId: groupId(),
    defCallId: ref().references(() => defCalls.id),
    userId: ref()
      .notNull()
      .references(() => users.id),
    accountId: ref().references(() => accounts.id),
    originX: smallint(),
    originY: smallint(),
    destinationX: smallint().notNull(),
    destinationY: smallint().notNull(),
    arrivalAt: instant(),
    units: jsonb().$type<Record<string, number>>().notNull(),
    upkeep: integer().notNull(),
    verified: boolean().notNull(),
    wave: smallint().notNull().default(0),
  },
  (t) => [
    check(
      'verified_is_complete',
      sql`not ${t.verified} or (${t.accountId} is not null and ${t.originX} is not null and ${t.originY} is not null and ${t.arrivalAt} is not null)`,
    ),
    uniqueIndex('reinforcements_dedup')
      .on(t.groupId, t.originX, t.originY, t.destinationX, t.destinationY, t.arrivalAt, t.wave)
      .where(sql`${t.verified}`),
  ],
)

// Scouted: answered by a scout report, which was posted in Discord and is not kept here.
export const scoutRequestStatus = pgEnum('scout_request_status', ['open', 'cancelled', 'scouted'])

// The two things the game lets scouts look at beside the troops, one per trip.
export const scoutKind = pgEnum('scout_kind', ['resources', 'defenses'])

// A member's wish to have a village scouted, most often an enemy's.
export const scoutRequests = pgTable(
  'scout_requests',
  {
    id: id(),
    groupId: groupId(),
    targetX: smallint().notNull(),
    targetY: smallint().notNull(),
    kind: scoutKind().notNull(),
    note: text(),
    status: scoutRequestStatus().notNull().default('open'),
    requestedByUserId: ref()
      .notNull()
      .references(() => users.id),
    // Who said they will scout it. One member at a time, so that two do not send
    // scouts for the same answer.
    scoutUserId: ref().references(() => users.id),
    createdAt: instant().notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('scout_requests_one_open_per_target_and_kind')
      .on(t.groupId, t.targetX, t.targetY, t.kind)
      .where(sql`${t.status} = 'open'`),
  ],
)

// A player who was in the group's alliance on one nightly map and not on the next.
// The leaders see it until one of them marks it as handled, which is kept with
// who did it, so that a notice cannot be made to vanish unseen.
export const allianceDepartures = pgTable(
  'alliance_departures',
  {
    id: id(),
    groupId: groupId(),
    travianPlayerId: integer().notNull(),
    playerName: text().notNull(),
    // Where the map shows the player now: the tag of the alliance they joined, or
    // null for none. Gone from the map means the account was deleted.
    joinedAllianceTag: text(),
    goneFromMap: boolean().notNull(),
    seenAt: instant().notNull().defaultNow(),
    handledByUserId: ref().references(() => users.id),
    handledAt: instant(),
  },
  (t) => [
    uniqueIndex('alliance_departures_one_unhandled_per_player')
      .on(t.groupId, t.travianPlayerId)
      .where(sql`${t.handledAt} is null`),
  ],
)

// One row per distinct way a parser failed, with a count. A game update that breaks
// a parser breaks it on every page every member sends, and that must stay a
// handful of rows.
export const parserFailures = pgTable(
  'parser_failures',
  {
    id: id(),
    gameworld: text().notNull(),
    parser: text().notNull(),
    page: text().notNull(),
    error: text().notNull(),
    version: text().notNull(),
    count: integer().notNull().default(1),
    firstSeenAt: instant().notNull().defaultNow(),
    lastSeenAt: instant().notNull().defaultNow(),
  },
  (t) => [unique('parser_failures_distinct').on(t.gameworld, t.parser, t.page, t.error, t.version)],
)
