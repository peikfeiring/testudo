import { gameworldFromUrl } from '@testudo/parsers'
import type {
  Capture,
  IngestResult,
  Parser,
  ParserFailure,
  TroopsToConfirm,
} from '@testudo/protocol'
import { and, eq, gt, gte, inArray, notInArray, or, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { sessionUser } from './auth.ts'
import { publishCall } from './calls.ts'
import { db } from './db/client.ts'
import {
  accounts,
  accountUsers,
  defCalls,
  gameworlds,
  groups,
  incomingAttacks,
  mapVillages,
  memberships,
  parserFailures,
  reinforcements,
  villageTroopDays,
  villages,
} from './db/schema.ts'
import { syncMembershipsIfStale } from './memberships.ts'
import { answerScoutRequest } from './scouting.ts'
import { arrivalTime, upkeepOf } from './units.ts'

const MAX_VILLAGES = 500
const MAX_NAME = 100
const MAX_REINFORCEMENTS = 200
const MAX_ATTACKS = 500
const MAX_COORDINATE = 400
const MAX_ARRIVES_IN_SECONDS = 30 * 24 * 60 * 60
const MAX_UNITS = 10_000_000
const MAX_TROOP_KINDS = 100
const MAX_RESOURCES = 100_000_000
// A village has fewer places to build on than this.
const MAX_BUILDINGS = 50

const isInt = (value: unknown): value is number => Number.isInteger(value)
const isName = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_NAME

const isAmong = (value: unknown, low: number, high: number): value is number =>
  isInt(value) && value >= low && value <= high

function isOwnPlayer(own: Partial<Capture['ownPlayer']> | undefined) {
  if (!own || !isName(own.name) || !Array.isArray(own.villages)) return false
  if (own.villages.length > MAX_VILLAGES) return false
  for (const village of own.villages) {
    if (!isInt(village?.id) || !isInt(village.x) || !isInt(village.y)) return false
    if (typeof village.name !== 'string' || village.name.length > MAX_NAME) return false
    // A web UI from before the village list's mark was read does not send it.
    if (village.underAttack !== undefined && typeof village.underAttack !== 'boolean') return false
  }
  return true
}

// Troops leave from the village whose rally point lists them, so an origin that is
// not one of the account's villages was misread.
function areReinforcements(sent: unknown, own: Capture['ownPlayer']) {
  if (!Array.isArray(sent) || sent.length > MAX_REINFORCEMENTS) return false
  for (const one of sent as Partial<NonNullable<Capture['reinforcements']>[number]>[]) {
    const { origin, destination, units } = one ?? {}
    if (!own.villages.some((village) => village.x === origin?.x && village.y === origin.y)) {
      return false
    }
    if (
      !isAmong(destination?.x, -MAX_COORDINATE, MAX_COORDINATE) ||
      !isAmong(destination.y, -MAX_COORDINATE, MAX_COORDINATE) ||
      !isAmong(one.arrivesIn, 0, MAX_ARRIVES_IN_SECONDS) ||
      !isAmong(one.arrivesPastHour, 0, 3599)
    ) {
      return false
    }
    if (typeof units !== 'object' || units === null || upkeepOf(units) === null) return false
    const counts = Object.values(units)
    if (counts.length === 0 || !counts.every((count) => isAmong(count, 1, MAX_UNITS))) return false
  }
  return true
}

// An attack is listed in the rally point of the village it is going to, so a target
// that is not one of the account's villages was misread.
function areAttacks(attacks: unknown, own: Capture['ownPlayer']) {
  if (!Array.isArray(attacks) || attacks.length > MAX_ATTACKS) return false
  for (const one of attacks as Partial<NonNullable<Capture['attacks']>[number]>[]) {
    const { origin, target } = one ?? {}
    if (!own.villages.some((village) => village.x === target?.x && village.y === target.y)) {
      return false
    }
    if (
      !isAmong(origin?.x, -MAX_COORDINATE, MAX_COORDINATE) ||
      !isAmong(origin.y, -MAX_COORDINATE, MAX_COORDINATE) ||
      !isAmong(one.arrivesIn, 0, MAX_ARRIVES_IN_SECONDS) ||
      !isAmong(one.arrivesPastHour, 0, 3599)
    ) {
      return false
    }
  }
  return true
}

// Keeps what stands for these villages as their troops of today, in UTC.
async function keepTroopDays(tx: Pick<typeof db, 'execute'>, villageIds: number[]) {
  if (villageIds.length === 0) return
  await tx.execute(sql`
    insert into ${villageTroopDays} (group_id, village_id, day, troops, partial)
    select group_id, id, (now() at time zone 'utc')::date, troops, troops_partial
    from ${villages} where ${inArray(villages.id, villageIds)}
    on conflict (village_id, day) do update set troops = excluded.troops, partial = excluded.partial`)
}

// Troops by the game's names for the units a player can have, with none left at zero.
const areUnits = (units: unknown): units is Record<string, number> =>
  typeof units === 'object' &&
  units !== null &&
  !Array.isArray(units) &&
  upkeepOf(units as Record<string, number>) !== null &&
  Object.values(units).every((count) => isAmong(count, 1, MAX_UNITS))

// A page gives the troops of the account's own villages, and of each once.
function areTroops(troops: unknown, own: Capture['ownPlayer']) {
  if (!Array.isArray(troops) || troops.length > MAX_VILLAGES) return false
  const given = new Set<number>()
  for (const one of troops as Partial<NonNullable<Capture['troops']>[number]>[]) {
    const { villageId, units, partial } = one ?? {}
    if (partial !== undefined && typeof partial !== 'boolean') return false
    if (!own.villages.some((village) => village.id === villageId) || given.has(villageId!)) {
      return false
    }
    given.add(villageId!)
    if (!areUnits(units)) return false
  }
  return true
}

const ISO_INSTANT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/
// A report cannot be from the future. A little is allowed for clocks that disagree.
const CLOCK_SLACK_MS = 5 * 60 * 1000

function isScoutReport(report: Record<string, any> | null) {
  const { target, scouts, troops, resources, buildings } = report ?? {}
  if (
    !isAmong(target?.x, -MAX_COORDINATE, MAX_COORDINATE) ||
    !isAmong(target.y, -MAX_COORDINATE, MAX_COORDINATE) ||
    typeof report!.at !== 'string' ||
    !ISO_INSTANT.test(report!.at) ||
    !(Date.parse(report!.at) <= Date.now() + CLOCK_SLACK_MS) ||
    !isAmong(scouts?.sent, 1, MAX_UNITS) ||
    !isAmong(scouts.lost, 0, scouts.sent)
  ) {
    return false
  }
  if (report!.kind === 'defenses') {
    const seen = Array.isArray(buildings) && buildings.length > 0 && buildings.length <= MAX_BUILDINGS
    if (!seen || !buildings.every(isName)) return false
  } else if (report!.kind === 'resources') {
    if (!isAmong(report!.cranny, 0, MAX_RESOURCES)) return false
    for (const resource of ['lumber', 'clay', 'iron', 'crop']) {
      if (!isAmong(resources?.[resource], 0, MAX_RESOURCES)) return false
    }
  } else {
    return false
  }
  if (!Array.isArray(troops) || troops.length > MAX_TROOP_KINDS) return false
  return troops.every(
    (kind) =>
      isName(kind?.unit) && isAmong(kind.count, 1, MAX_UNITS) && isAmong(kind.lost, 0, MAX_UNITS),
  )
}

// The capture, or the parser whose part of it cannot be right.
function readCapture(body: unknown): Capture | { malformed: Parser } {
  const capture = body as Partial<Capture> | null
  if (typeof capture?.gameworld !== 'string' || !gameworldFromUrl(`https://${capture.gameworld}`)) {
    return { malformed: 'ownPlayer' }
  }
  if (!isOwnPlayer(capture.ownPlayer)) return { malformed: 'ownPlayer' }
  const { gameworld, ownPlayer, reinforcements, attacks, troops, scoutReport } =
    capture as Capture
  if (reinforcements !== undefined && !areReinforcements(reinforcements, ownPlayer)) {
    return { malformed: 'outgoingReinforcements' }
  }
  if (attacks !== undefined && !areAttacks(attacks, ownPlayer)) {
    return { malformed: 'incomingAttacks' }
  }
  if (troops !== undefined && !areTroops(troops, ownPlayer)) {
    return { malformed: 'villageTroops' }
  }
  if (scoutReport !== undefined && !isScoutReport(scoutReport)) {
    return { malformed: 'scoutReport' }
  }
  return { gameworld, ownPlayer, reinforcements, attacks, troops, scoutReport }
}

// Short, plain values only: a report says where a parser failed, never what was on the page.
const FAILURE_FIELDS = {
  parser: /^\w{1,50}$/,
  page: /^\/[\w./-]{0,100}$/,
  error: /^[\w ]{1,50}$/,
  version: /^[\w.-]{1,20}$/,
}

function readFailure(body: unknown): ParserFailure | null {
  const failure = body as Partial<ParserFailure> | null
  if (typeof failure?.gameworld !== 'string' || !gameworldFromUrl(`https://${failure.gameworld}`)) {
    return null
  }
  for (const [field, allowed] of Object.entries(FAILURE_FIELDS)) {
    const value = failure[field as keyof typeof FAILURE_FIELDS]
    if (typeof value !== 'string' || !allowed.test(value)) return null
  }
  const { gameworld, parser, page, error, version } = failure as ParserFailure
  return { gameworld, parser, page, error, version }
}

export const ingest = new Hono()
  .post('/failures', async (c) => {
    const user = await sessionUser(c)
    if (!user) return c.json({ error: 'unauthenticated' }, 401)
    const failure = readFailure(await c.req.json().catch(() => null))
    if (!failure) return c.json({ error: 'malformed report' }, 400)
    const [row] = await db
      .insert(parserFailures)
      .values(failure)
      .onConflictDoUpdate({
        target: [
          parserFailures.gameworld,
          parserFailures.parser,
          parserFailures.page,
          parserFailures.error,
          parserFailures.version,
        ],
        // The database's clock, like the default that stamped the first sighting.
        set: { count: sql`${parserFailures.count} + 1`, lastSeenAt: sql`now()` },
      })
      .returning({ count: parserFailures.count })
    if (row!.count === 1) console.error('a parser failed in a way not seen before', failure)
    return c.body(null, 204)
  })
  // The player's answer to troops that a page gave while leaving some out: they
  // replace what is kept for the village. Whoever plays the account may say so.
  .post('/troops', async (c) => {
    const user = await sessionUser(c)
    if (!user) return c.json({ error: 'unauthenticated' }, 401)
    const { villageId, units } = (await c.req.json().catch(() => null)) ?? {}
    if (!Number.isInteger(villageId) || !areUnits(units)) {
      return c.json({ error: 'malformed troops' }, 400)
    }
    const [played] = await db
      .select({ id: villages.id })
      .from(villages)
      .innerJoin(
        accountUsers,
        and(eq(accountUsers.accountId, villages.accountId), eq(accountUsers.userId, user.id)),
      )
      .innerJoin(
        memberships,
        and(eq(memberships.groupId, villages.groupId), eq(memberships.userId, user.id)),
      )
      .where(eq(villages.id, villageId))
    if (!played) return c.json({ error: 'not_your_village' }, 403)
    await db.transaction(async (tx) => {
      await tx
        .update(villages)
        .set({ troops: units, troopsReadAt: new Date(), troopsPartial: true })
        .where(eq(villages.id, villageId))
      await keepTroopDays(tx, [villageId])
    })
    return c.body(null, 204)
  })
  .post('/', async (c) => {
  const user = await sessionUser(c)
  if (!user) return c.json({ error: 'unauthenticated' }, 401)
  const capture = readCapture(await c.req.json().catch(() => null))
  if ('malformed' in capture) {
    return c.json({ error: 'malformed capture', parser: capture.malformed }, 400)
  }
  const { ownPlayer } = capture
  const readAt = new Date()

  await syncMembershipsIfStale(user)
  const [group] = await db
    .select({ id: groups.id, name: groups.name, gameworldId: groups.gameworldId })
    .from(memberships)
    .innerJoin(groups, eq(groups.id, memberships.groupId))
    .innerJoin(gameworlds, eq(gameworlds.id, groups.gameworldId))
    .where(and(eq(memberships.userId, user.id), eq(gameworlds.host, capture.gameworld)))
  if (!group) return c.json<IngestResult>({ synced: false, reason: 'no_group' })

  // The page does not carry the player's id, but the map import does. A player who
  // registered after the last import is not on it yet. Nor does a pasted page say
  // which gameworld it is from, so a player of that name is not enough: one of the
  // villages on the page has to be theirs on this gameworld's map.
  const [onMap] = await db
    .select({ travianPlayerId: mapVillages.travianPlayerId })
    .from(mapVillages)
    .where(
      and(
        eq(mapVillages.gameworldId, group.gameworldId),
        eq(mapVillages.playerName, ownPlayer.name),
        or(
          ...ownPlayer.villages.map((village) =>
            and(eq(mapVillages.x, village.x), eq(mapVillages.y, village.y)),
          ),
        ),
      ),
    )
    .limit(1)
  if (!onMap) return c.json<IngestResult>({ synced: false, reason: 'account_not_on_map' })

  const callsToUpdate = new Set<number>()
  const drafts = new Set<number>()
  const troopsToConfirm: TroopsToConfirm[] = []
  await db.transaction(async (tx) => {
    const [account] = await tx
      .insert(accounts)
      .values({
        groupId: group.id,
        travianPlayerId: onMap.travianPlayerId,
        name: ownPlayer.name,
        villagesCapturedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [accounts.groupId, accounts.travianPlayerId],
        set: { name: ownPlayer.name, villagesCapturedAt: new Date() },
      })
      .returning({ id: accounts.id })
    const accountId = account!.id

    await tx
      .insert(accountUsers)
      .values({ groupId: group.id, accountId, userId: user.id })
      .onConflictDoNothing()

    await tx.delete(villages).where(
      and(
        eq(villages.accountId, accountId),
        notInArray(villages.travianVillageId, [0, ...ownPlayer.villages.map((v) => v.id)]),
      ),
    )
    const troopsChanged: number[] = []
    for (const village of ownPlayer.villages) {
      const { name, x, y, underAttack } = village
      // Only the village's own rally point lists the attacks on it.
      const listed = capture.attacks?.some(({ target }) => target.x === x && target.y === y)
      const owned = capture.troops?.find(({ villageId }) => villageId === village.id)
      // A page that does not say must not wipe what an earlier one said.
      const read = {
        name,
        x,
        y,
        ...(underAttack !== undefined && { underAttack, attacksReadAt: readAt }),
        ...(listed && { attackListReadAt: readAt }),
        ...(owned &&
          !owned.partial && { troops: owned.units, troopsReadAt: readAt, troopsPartial: false }),
      }
      const [kept] = await tx
        .insert(villages)
        .values({ groupId: group.id, accountId, travianVillageId: village.id, ...read })
        .onConflictDoUpdate({
          target: [villages.accountId, villages.travianVillageId],
          set: read,
        })
        .returning()
      if (read.troops) troopsChanged.push(kept!.id)
      // Troops from a page that left some out are fewer than the village has. They
      // are better than none, but whether they replace troops already kept is for
      // the player to say.
      if (owned?.partial) {
        if (kept!.troops && kept!.troopsReadAt) {
          troopsToConfirm.push({
            villageId: kept!.id,
            name,
            x,
            y,
            kept: {
              units: kept!.troops,
              upkeep: upkeepOf(kept!.troops) ?? 0,
              readAt: kept!.troopsReadAt.toISOString(),
              partial: kept!.troopsPartial,
            },
            given: { units: owned.units, upkeep: upkeepOf(owned.units) ?? 0 },
          })
        } else {
          await tx
            .update(villages)
            .set({ troops: owned.units, troopsReadAt: readAt, troopsPartial: true })
            .where(eq(villages.id, kept!.id))
          troopsChanged.push(kept!.id)
        }
      }
    }
    await keepTroopDays(tx, troopsChanged)

    // Troops that leave one village for another and arrive on the same second
    // look alike on the page. Their place among their like tells them apart.
    const alike = new Map<string, number>()
    for (const { origin, destination, arrivesIn, arrivesPastHour, units } of capture.reinforcements ?? []) {
      const arrivalAt = arrivalTime(readAt, arrivesIn, arrivesPastHour)
      const journey = [origin.x, origin.y, destination.x, destination.y, arrivalAt.getTime()].join()
      const wave = alike.get(journey) ?? 0
      alike.set(journey, wave + 1)
      const [call] = await tx
        .select({ id: defCalls.id })
        .from(defCalls)
        .where(
          and(
            eq(defCalls.groupId, group.id),
            eq(defCalls.targetX, destination.x),
            eq(defCalls.targetY, destination.y),
            inArray(defCalls.status, ['draft', 'open']),
            gte(defCalls.landingAt, arrivalAt),
          ),
        )
      const upkeep = upkeepOf(units)!
      // The same troops are read again every time the rally point is sent. Only a
      // row that is new or changed comes back, so that a call's Discord message is
      // edited when there is something new to say and not on every sending.
      const [changed] = await tx
        .insert(reinforcements)
        .values({
          groupId: group.id,
          defCallId: call?.id,
          userId: user.id,
          accountId,
          originX: origin.x,
          originY: origin.y,
          destinationX: destination.x,
          destinationY: destination.y,
          arrivalAt,
          units,
          upkeep,
          verified: true,
          wave,
        })
        .onConflictDoUpdate({
          target: [
            reinforcements.groupId,
            reinforcements.originX,
            reinforcements.originY,
            reinforcements.destinationX,
            reinforcements.destinationY,
            reinforcements.arrivalAt,
            reinforcements.wave,
          ],
          targetWhere: sql`verified`,
          set: {
            units,
            upkeep,
            defCallId: sql`coalesce(${reinforcements.defCallId}, excluded.def_call_id)`,
          },
          setWhere: sql`(${reinforcements.units}, ${reinforcements.upkeep}, ${reinforcements.defCallId})
            is distinct from
            (excluded.units, excluded.upkeep, coalesce(${reinforcements.defCallId}, excluded.def_call_id))`,
        })
        .returning({ defCallId: reinforcements.defCallId })
      if (changed?.defCallId) callsToUpdate.add(changed.defCallId)
    }

    const alikeAttacks = new Map<string, number>()
    for (const { origin, target, arrivesIn, arrivesPastHour } of capture.attacks ?? []) {
      const landingAt = arrivalTime(readAt, arrivesIn, arrivesPastHour)
      const journey = [origin.x, origin.y, target.x, target.y, landingAt.getTime()].join()
      const wave = alikeAttacks.get(journey) ?? 0
      alikeAttacks.set(journey, wave + 1)
      const [known] = await tx
        .select({ id: defCalls.id, status: defCalls.status })
        .from(incomingAttacks)
        .innerJoin(defCalls, eq(defCalls.id, incomingAttacks.defCallId))
        .where(
          and(
            eq(incomingAttacks.groupId, group.id),
            eq(incomingAttacks.targetX, target.x),
            eq(incomingAttacks.targetY, target.y),
            eq(incomingAttacks.originX, origin.x),
            eq(incomingAttacks.originY, origin.y),
            eq(incomingAttacks.landingAt, landingAt),
            eq(incomingAttacks.wave, wave),
          ),
        )
      // Whoever cancelled a call has said that its attacks need none, so those stay
      // with it. An attack that outlasted its call is still on its way and needs one.
      if (known && known.status !== 'landed') {
        if (known.status === 'draft') drafts.add(known.id)
        continue
      }

      await tx
        .insert(defCalls)
        .values({ groupId: group.id, targetX: target.x, targetY: target.y, landingAt })
        .onConflictDoNothing({
          target: [defCalls.groupId, defCalls.targetX, defCalls.targetY],
          where: sql`status in ('draft', 'open')`,
        })
      const [call] = await tx
        .select({ id: defCalls.id, status: defCalls.status })
        .from(defCalls)
        .where(
          and(
            eq(defCalls.groupId, group.id),
            eq(defCalls.targetX, target.x),
            eq(defCalls.targetY, target.y),
            inArray(defCalls.status, ['draft', 'open']),
          ),
        )
      await tx
        .insert(incomingAttacks)
        .values({
          groupId: group.id,
          defCallId: call!.id,
          targetX: target.x,
          targetY: target.y,
          originX: origin.x,
          originY: origin.y,
          landingAt,
          wave,
        })
        .onConflictDoUpdate({
          target: [
            incomingAttacks.groupId,
            incomingAttacks.targetX,
            incomingAttacks.targetY,
            incomingAttacks.originX,
            incomingAttacks.originY,
            incomingAttacks.landingAt,
            incomingAttacks.wave,
          ],
          set: { defCallId: call!.id },
        })
      if (call!.status !== 'draft') continue
      drafts.add(call!.id)
      // A draft lands when the first of its attacks does. An open call keeps the
      // time it was posted with.
      await tx
        .update(defCalls)
        .set({ landingAt })
        .where(and(eq(defCalls.id, call!.id), gt(defCalls.landingAt, landingAt)))
    }
  })
  for (const callId of callsToUpdate) await publishCall(callId)
  const scoutReport =
    capture.scoutReport &&
    (await answerScoutRequest(group.id, user.discordUsername, capture.scoutReport))
  return c.json<IngestResult>({
    synced: true,
    group: group.name,
    account: ownPlayer.name,
    scoutReport,
    drafts: drafts.size > 0 ? [...drafts] : undefined,
    troopsToConfirm: troopsToConfirm.length > 0 ? troopsToConfirm : undefined,
  })
})
