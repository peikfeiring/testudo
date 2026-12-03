import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { db } from '../db/client.ts'
import { gameworlds, mapVillages } from '../db/schema.ts'
import { importMap, importStaleMaps } from './import.ts'

const host = `test-${crypto.randomUUID()}.x1.europe.travian.com`
let gameworld: { id: number; host: string }

const village = (x: number, name: string) =>
  `INSERT INTO \`x_world\` VALUES (1,${x},0,1,2,'${name}',3,'P',0,'',5,NULL,TRUE,NULL,NULL,NULL);`

const exportAnswers = (body: string, status = 200) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })))

const importedNames = async () =>
  (await db.select().from(mapVillages).where(eq(mapVillages.gameworldId, gameworld.id)))
    .map((row) => row.name)
    .sort()

beforeAll(async () => {
  const [row] = await db.insert(gameworlds).values({ host, speed: 1 }).returning()
  gameworld = row!
})

afterEach(() => vi.unstubAllGlobals())

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.id, gameworld.id))
  await db.$client.end()
})

test('fetches the export from the gameworld and stores its villages', async () => {
  exportAnswers([village(1, 'A'), village(2, 'B')].join('\n'))
  expect(await importMap(gameworld)).toBe(2)
  expect(fetch).toHaveBeenCalledWith(`https://${host}/map.sql`)
  expect(await importedNames()).toEqual(['A', 'B'])
})

test('a later import replaces the earlier one', async () => {
  exportAnswers([village(2, 'B renamed'), village(3, 'C')].join('\n'))
  await importMap(gameworld)
  expect(await importedNames()).toEqual(['B renamed', 'C'])
})

test('a broken, empty or failing export leaves the stored map alone', async () => {
  exportAnswers(`${village(9, 'Z')}\n<html>Maintenance</html>`)
  await expect(importMap(gameworld)).rejects.toThrow('line 2')
  exportAnswers('')
  await expect(importMap(gameworld)).rejects.toThrow('empty')
  exportAnswers('gone', 404)
  await expect(importMap(gameworld)).rejects.toThrow('404')
  expect(await importedNames()).toEqual(['B renamed', 'C'])
})

test('the refresh imports only gameworlds whose map is older than a day', async () => {
  exportAnswers(village(5, 'Fresh'))
  await importStaleMaps()
  expect(await importedNames()).toEqual(['B renamed', 'C'])

  await db
    .update(gameworlds)
    .set({ mapImportedAt: new Date(Date.now() - 25 * 60 * 60 * 1000) })
    .where(eq(gameworlds.id, gameworld.id))
  await importStaleMaps()
  expect(await importedNames()).toEqual(['Fresh'])
})
