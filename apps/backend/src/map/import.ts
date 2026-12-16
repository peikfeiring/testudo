import { and, eq, isNull, lt, or, sql } from 'drizzle-orm'
import { db } from '../db/client.ts'
import {
  allianceDepartures,
  gameworlds,
  groups,
  mapPlayerDays,
  mapPlayers,
  mapVillages,
} from '../db/schema.ts'
import { parseMapSql, type MapVillage } from './parse.ts'

// The hour of the day, in UTC, from which a day's map is fetched. Travian says it
// publishes the map each night and not when: this is morning in Europe, where the
// gameworlds in use are. One hour for every day gives one import to each day.
const IMPORT_HOUR_UTC = 5
const INSERT_BATCH = 1000

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]

// The players of each alliance that a group on the gameworld is linked to, as the
// stored map has them.
const alliancePlayers = (tx: Transaction, gameworldId: number) =>
  tx
    .selectDistinct({
      groupId: groups.id,
      allianceId: mapVillages.travianAllianceId,
      travianPlayerId: mapVillages.travianPlayerId,
      playerName: mapVillages.playerName,
    })
    .from(groups)
    .innerJoin(
      mapVillages,
      and(
        eq(mapVillages.gameworldId, groups.gameworldId),
        eq(mapVillages.travianAllianceId, groups.travianAllianceId),
      ),
    )
    .where(eq(groups.gameworldId, gameworldId))

// Notes for each group who was in its alliance on the last map and is not on this
// one. Leaving is seen once, on the night it happens, so a notice that a leader
// has handled does not come back. A notice nobody has handled yet follows the
// player: it says where they are now, and goes when they are back in the alliance.
async function noteDepartures(
  tx: Transaction,
  gameworldId: number,
  before: Awaited<ReturnType<typeof alliancePlayers>>,
  villages: MapVillage[],
) {
  const unhandled = await tx
    .select({
      groupId: groups.id,
      allianceId: groups.travianAllianceId,
      travianPlayerId: allianceDepartures.travianPlayerId,
      playerName: allianceDepartures.playerName,
    })
    .from(allianceDepartures)
    .innerJoin(groups, eq(groups.id, allianceDepartures.groupId))
    .where(and(eq(groups.gameworldId, gameworldId), isNull(allianceDepartures.handledAt)))

  // All of a player's villages are in the player's alliance, so any one tells it.
  const villageOf = new Map(villages.map((village) => [village.travianPlayerId, village]))
  const alliances = new Set(villages.map((village) => village.travianAllianceId))
  for (const { groupId, allianceId, travianPlayerId, playerName } of [...before, ...unhandled]) {
    // An alliance that is gone from the map did not lose its players one by one.
    if (allianceId === null || !alliances.has(allianceId)) continue
    const now = villageOf.get(travianPlayerId)
    if (now?.travianAllianceId === allianceId) {
      await tx
        .delete(allianceDepartures)
        .where(
          and(
            eq(allianceDepartures.groupId, groupId),
            eq(allianceDepartures.travianPlayerId, travianPlayerId),
            isNull(allianceDepartures.handledAt),
          ),
        )
      continue
    }
    const where = { joinedAllianceTag: now?.allianceTag ?? null, goneFromMap: !now }
    await tx
      .insert(allianceDepartures)
      .values({ groupId, travianPlayerId, playerName, ...where })
      .onConflictDoUpdate({
        target: [allianceDepartures.groupId, allianceDepartures.travianPlayerId],
        targetWhere: sql`handled_at is null`,
        set: where,
      })
  }
}

// Brings what is kept of each player in line with the map just stored: their
// population now, and this import as the time they last grew if they are larger
// than before. Players who are gone from the map are forgotten.
async function notePopulations(tx: Transaction, gameworldId: number) {
  await tx.execute(sql`
    insert into ${mapPlayers} (gameworld_id, travian_player_id, population)
    select gameworld_id, travian_player_id, sum(population)
    from ${mapVillages}
    where gameworld_id = ${gameworldId}
    group by gameworld_id, travian_player_id
    on conflict (gameworld_id, travian_player_id) do update set
      grew_at = case
        when excluded.population > ${mapPlayers.population} then excluded.grew_at
        else ${mapPlayers.grewAt}
      end,
      population = excluded.population`)
  await tx.execute(sql`
    delete from ${mapPlayers}
    where gameworld_id = ${gameworldId}
      and travian_player_id not in (
        select travian_player_id from ${mapVillages} where gameworld_id = ${gameworldId}
      )`)
}

// Keeps the night: what every player on the map just stored has, under the day of
// the import. A second import on the same day takes the place of the first.
async function keepNight(tx: Transaction, gameworldId: number) {
  const today = sql`(now() at time zone 'utc')::date`
  await tx
    .delete(mapPlayerDays)
    .where(and(eq(mapPlayerDays.gameworldId, gameworldId), eq(mapPlayerDays.day, today)))
  // All of a player's villages are in the player's alliance, so any one tells it.
  await tx.execute(sql`
    insert into ${mapPlayerDays}
      (gameworld_id, travian_player_id, day, travian_alliance_id, alliance_tag, population, villages)
    select gameworld_id, travian_player_id, ${today}, max(travian_alliance_id), max(alliance_tag),
      sum(population), count(*)
    from ${mapVillages}
    where gameworld_id = ${gameworldId}
    group by gameworld_id, travian_player_id`)
}

export async function importMap(gameworld: { id: number; host: string }) {
  const res = await fetch(`https://${gameworld.host}/map.sql`)
  if (!res.ok) throw new Error(`map export of ${gameworld.host} answered ${res.status}`)
  const villages = parseMapSql(await res.text())
  if (villages.length === 0) throw new Error(`map export of ${gameworld.host} is empty`)

  await db.transaction(async (tx) => {
    const before = await alliancePlayers(tx, gameworld.id)
    await tx.delete(mapVillages).where(eq(mapVillages.gameworldId, gameworld.id))
    for (let from = 0; from < villages.length; from += INSERT_BATCH) {
      const batch = villages.slice(from, from + INSERT_BATCH)
      await tx
        .insert(mapVillages)
        .values(batch.map((village) => ({ gameworldId: gameworld.id, ...village })))
    }
    await noteDepartures(tx, gameworld.id, before, villages)
    await notePopulations(tx, gameworld.id)
    await keepNight(tx, gameworld.id)
    await tx
      .update(gameworlds)
      .set({ mapImportedAt: new Date() })
      .where(eq(gameworlds.id, gameworld.id))
  })
  return villages.length
}

// Imports the gameworlds that have not been imported since the day's import fell
// due, and those never imported. It is called every hour, and one that fails is
// tried again on the next call.
export async function importStaleMaps() {
  const due = new Date()
  due.setUTCHours(IMPORT_HOUR_UTC, 0, 0, 0)
  if (due.getTime() > Date.now()) due.setUTCDate(due.getUTCDate() - 1)
  const stale = await db
    .select({ id: gameworlds.id, host: gameworlds.host })
    .from(gameworlds)
    .where(or(isNull(gameworlds.mapImportedAt), lt(gameworlds.mapImportedAt, due)))
  for (const gameworld of stale) {
    try {
      const count = await importMap(gameworld)
      console.log(`imported ${count} map villages for ${gameworld.host}`)
    } catch (error) {
      console.error(`map import failed for ${gameworld.host}`, error)
    }
  }
}
