import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { parseOwnPlayer } from './own-player.ts'
import { parseVillageStatisticsTroops } from './village-statistics.ts'

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
// The saved pages are not in the repository, so the test on them only runs where they exist.
const samples = join(import.meta.dirname, '../samples')
const sample = (name: string) => parse(readFileSync(join(samples, `${name}.html`), 'utf8'))

const ICONS = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9', 'u10', 'uhero']
// The troops tab of the village statistics, with one of its lists shown.
const statistics = ({
  shown = 'own',
  icons = ICONS,
  rows = [
    { link: '/building?newdid=31&id=39', counts: ['1,250', '40', '0', '0', '0', '0', '0', '0', '0', '3', '1'] },
    { link: 'https://ts1.x1.europe.travian.com/building?newdid=32&id=39', counts: ICONS.map(() => '0') },
  ],
  marked = 'active',
} = {}) => `
<div id="content" class="village3 village3Troops">
  <div class="contentNavi subNavi"><div class="scrollingContainer">
    <div class="content favor favorKeytroops"><a class="tabItem active">Troops</a></div>
  </div></div>
  <div class="contentNavi tabNavi">
    ${['own', 'support', 'smithy']
      .map(
        (list) => `<div class="container ${list === shown ? marked : 'normal'}">
          <div class="content favor favorKey${list}"><a class="tabItem">A list</a></div>
        </div>`,
      )
      .join('')}
  </div>
  <table id="troops">
    <thead><tr><th class="villageName">Village</th>
      ${icons.map((icon) => `<td class="unit"><img class="unit ${icon}" alt="A unit"></td>`).join('')}
    </tr></thead>
    <tbody>
      ${rows
        .map(
          (row) => `<tr><td class="villageName"><a href="${row.link}">A village</a></td>
            ${row.counts.map((count) => `<td${count === '0' ? ' class="none"' : ''}>${count}</td>`).join('')}</tr>`,
        )
        .join('')}
      <tr><td class="empty" colspan="12"></td></tr>
      <tr class="sum"><td class="vil">Sum</td>${icons.map(() => '<td>9</td>').join('')}</tr>
    </tbody>
  </table>
</div>`

test('reads the troops that belong to each village, by the number of the village', () => {
  expect(parseVillageStatisticsTroops(parse(statistics()))).toEqual([
    { villageId: 31, units: { u1: 1250, u2: 40, u10: 3, uhero: 1 } },
    { villageId: 32, units: {} },
  ])
})

test('reads nothing from the other lists under the troops tab, nor from any other page', () => {
  expect(parseVillageStatisticsTroops(parse(statistics({ shown: 'support' })))).toEqual([])
  expect(parseVillageStatisticsTroops(parse(statistics({ shown: 'smithy' })))).toEqual([])
  expect(parseVillageStatisticsTroops(parse('<div id="content" class="village3"><table id="troops"></table></div>'))).toEqual([])
  expect(parseVillageStatisticsTroops(parse('<p>Log in</p>'))).toEqual([])
})

test('fails loudly on a troops tab it does not understand', () => {
  for (const changed of [
    // No list is marked as the one shown, so which one this is cannot be told.
    { marked: 'chosen' },
    { icons: ['u1', 'u2'] },
    { icons: ICONS.map(() => 'unit') },
    { rows: [] },
    { rows: [{ link: '/building?id=39', counts: ICONS.map(() => '0') }] },
    { rows: [{ link: '/building?newdid=31', counts: ICONS.map(() => '?') }] },
  ]) {
    expect(() => parseVillageStatisticsTroops(parse(statistics(changed)))).toThrow()
  }
})

test.skipIf(!existsSync(samples))('reads the troops of every village on the saved page', () => {
  const page = sample('clipboard-village-statistics-troops')
  const own = parseOwnPlayer(page)!.villages.map((village) => village.id)
  const troops = parseVillageStatisticsTroops(page)
  expect(troops.map((village) => village.villageId).sort()).toEqual(own.sort())
  expect(troops.some((village) => Object.keys(village.units).length > 0)).toBe(true)
  for (const { units } of troops) {
    for (const [unit, count] of Object.entries(units)) {
      expect(unit).toMatch(/^u(\d+|hero)$/)
      expect(count).toBeGreaterThan(0)
    }
  }
  for (const other of ['dorf1', 'rally-point-outgoing', 'clipboard-rally-point-troops', 'clipboard-scout-report']) {
    expect(parseVillageStatisticsTroops(sample(other))).toEqual([])
  }
})
