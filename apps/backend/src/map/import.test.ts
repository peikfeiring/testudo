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

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// The refresh is tried at moments of a year long past, so that it leaves alone the
// gameworlds other tests have imported in the meantime.
const itIs = (time: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(time) })
const lastImported = (time: string | null) =>
  db
    .update(gameworlds)
    .set({ mapImportedAt: time === null ? null : new Date(time) })
    .where(eq(gameworlds.id, gameworld.id))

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

test('the refresh imports a gameworld once a day, from five in the morning UTC', async () => {
  await lastImported('2020-03-09T05:20:00Z')
  exportAnswers(village(5, 'Fresh'))
  itIs('2020-03-10T04:59:00Z')
  await importStaleMaps()
  expect(await importedNames()).toEqual(['B renamed', 'C'])

  itIs('2020-03-10T05:00:00Z')
  await importStaleMaps()
  expect(await importedNames()).toEqual(['Fresh'])

  exportAnswers(village(6, 'Again'))
  itIs('2020-03-10T06:00:00Z')
  await importStaleMaps()
  itIs('2020-03-11T04:59:00Z')
  await importStaleMaps()
  expect(await importedNames()).toEqual(['Fresh'])

  itIs('2020-03-11T05:00:00Z')
  await importStaleMaps()
  expect(await importedNames()).toEqual(['Again'])
})

test('an import that ran late does not make the next one late', async () => {
  await lastImported('2020-03-09T08:40:00Z')
  exportAnswers(village(7, 'On time'))
  itIs('2020-03-10T05:00:00Z')
  await importStaleMaps()
  expect(await importedNames()).toEqual(['On time'])
})

test('a gameworld that has never been imported is imported at once', async () => {
  await lastImported(null)
  exportAnswers(village(8, 'First'))
  itIs('2020-03-10T01:00:00Z')
  await importStaleMaps()
  expect(await importedNames()).toEqual(['First'])
})
