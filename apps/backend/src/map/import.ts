import { eq, isNull, lt, or } from 'drizzle-orm'
import { db } from '../db/client.ts'
import { gameworlds, mapVillages } from '../db/schema.ts'
import { parseMapSql } from './parse.ts'

const DAY_MS = 24 * 60 * 60 * 1000
const INSERT_BATCH = 1000

export async function importMap(gameworld: { id: number; host: string }) {
  const res = await fetch(`https://${gameworld.host}/map.sql`)
  if (!res.ok) throw new Error(`map export of ${gameworld.host} answered ${res.status}`)
  const villages = parseMapSql(await res.text())
  if (villages.length === 0) throw new Error(`map export of ${gameworld.host} is empty`)

  await db.transaction(async (tx) => {
    await tx.delete(mapVillages).where(eq(mapVillages.gameworldId, gameworld.id))
    for (let from = 0; from < villages.length; from += INSERT_BATCH) {
      const batch = villages.slice(from, from + INSERT_BATCH)
      await tx
        .insert(mapVillages)
        .values(batch.map((village) => ({ gameworldId: gameworld.id, ...village })))
    }
    await tx
      .update(gameworlds)
      .set({ mapImportedAt: new Date() })
      .where(eq(gameworlds.id, gameworld.id))
  })
  return villages.length
}

export async function importStaleMaps() {
  const stale = await db
    .select({ id: gameworlds.id, host: gameworlds.host })
    .from(gameworlds)
    .where(
      or(isNull(gameworlds.mapImportedAt), lt(gameworlds.mapImportedAt, new Date(Date.now() - DAY_MS))),
    )
  for (const gameworld of stale) {
    try {
      const count = await importMap(gameworld)
      console.log(`imported ${count} map villages for ${gameworld.host}`)
    } catch (error) {
      console.error(`map import failed for ${gameworld.host}`, error)
    }
  }
}
