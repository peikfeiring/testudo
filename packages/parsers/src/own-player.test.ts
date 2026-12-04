import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { parseOwnPlayer } from './own-player.ts'

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
// The saved pages are not in the repository, so these tests only run where they exist.
const samples = join(import.meta.dirname, '../samples')
const sample = (name: string) => parse(readFileSync(join(samples, `${name}.html`), 'utf8'))
const pageWith = (viewData: string) =>
  parse(`<script>render({ gqlQuery: "query{ownPlayer{name}}", viewData: ${viewData}, })</script>`)

test.skipIf(!existsSync(samples))('recognises the same account on every saved page', () => {
  const [first, ...rest] = ['dorf1', 'rally-point-incoming', 'rally-point-outgoing'].map((name) =>
    parseOwnPlayer(sample(name)),
  )
  expect(first!.name).not.toBe('')
  expect(first!.villages.map((village) => village.id)).toContain(first!.activeVillageId)
  for (const village of first!.villages) expect(village.incomingAttacks).toBeTypeOf('number')
  for (const other of rest) expect(other).toEqual(first)
})

test('reads villages inside village list groups, and names with braces and quotes', () => {
  const viewData = JSON.stringify({
    ownPlayer: {
      name: 'Tricky "}{" name',
      tribeId: 3,
      isSitter: true,
      village: { id: 2 },
      villageList: [
        { id: 1, name: 'Loose', distance: 0, incomingAttacksAmount: 0, x: 1, y: -1 },
        {
          id: 9,
          name: 'Group',
          color: 'red',
          villages: [{ id: 2, name: 'Grouped', incomingAttacksAmount: 3, x: 5, y: 6 }],
        },
      ],
    },
  })
  expect(parseOwnPlayer(pageWith(viewData))).toEqual({
    name: 'Tricky "}{" name',
    tribeId: 3,
    isSitter: true,
    activeVillageId: 2,
    villages: [
      { id: 1, name: 'Loose', x: 1, y: -1, incomingAttacks: 0 },
      { id: 2, name: 'Grouped', x: 5, y: 6, incomingAttacks: 3 },
    ],
  })
})

test('finds no account on a page without the data', () => {
  expect(parseOwnPlayer(parse('<p>Log in</p><script>var a = 1</script>'))).toBeNull()
  expect(parseOwnPlayer(pageWith('{"bootstrapData":{}}'))).toBeNull()
})

test('fails loudly when the data is cut off', () => {
  expect(() => parseOwnPlayer(parse('<script>x({ viewData: {"ownPlayer":{"name":"A" })</script>'))).toThrow()
})
