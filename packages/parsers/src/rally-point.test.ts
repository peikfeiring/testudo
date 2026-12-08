import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { parseOwnPlayer } from './own-player.ts'
import { parseOutgoingReinforcements } from './rally-point.ts'

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
// The saved pages are not in the repository, so the test on them only runs where they exist.
const samples = join(import.meta.dirname, '../samples')
const sample = (name: string) => parse(readFileSync(join(samples, `${name}.html`), 'utf8'))

// The field of the map at these coordinates, as the game's links name it.
const field = (x: number, y: number) => (200 - y) * 401 + (x + 200) + 1

// A movement as the rally point shows it, with the marks the game puts around numbers.
const movement = ({
  kind = 'outSupply',
  site = '',
  home = field(12, -34),
  coordinates = ['(‭12‬', '‭−‭34‬‬)'],
  to = field(-7, 150),
  icons = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9', 'u10', 'uhero'],
  counts = ['1,250', '0', '0', '40', '0', '0', '0', '0', '0', '0', '1'],
  countdown = '8300',
  at = ' at 14:18:27',
} = {}) => `
<table class="troop_details ${kind}">
  <thead><tr>
    <td class="role"><a href="${site}/map?d=${home}">Hold</a></td>
    <td colspan="11" class="troopHeadline"><a href="${site}/map?d=${to}">Reinforcement for Mill</a></td>
  </tr></thead>
  <tbody class="units"><tr>
    <th class="coords">‭<span class="coordinates coordinatesWrapper"><span class="coordinateX">${coordinates[0]}</span><span class="coordinatePipe">|</span><span class="coordinateY">${coordinates[1]}</span></span>‬</th>
    ${icons.map((icon) => `<td class="uniticon"><a><img class="unit ${icon}" alt="A unit"></a></td>`).join('')}
  </tr></tbody>
  <tbody class="units last"><tr>
    <th>Troops</th>
    ${counts.map((count) => `<td class="unit${count === '0' ? ' none' : ''}"> ${count} </td>`).join('')}
  </tr></tbody>
  <tbody class="infos"><tr><th>Arrival</th><td colspan="11">
    <div class="in">in <span class="timer" counting="down" value="${countdown}">2:18:20</span> hrs.</div>
    <div class="abort"><button type="button" class="icon"><img class="del"></button></div>
    <div class="at"><span>${at}</span><span> </span></div>
  </td></tr></tbody>
</table>`

test('reads the reinforcements on their way out of the village', () => {
  expect(parseOutgoingReinforcements(parse(movement()))).toEqual([
    {
      origin: { x: 12, y: -34 },
      destination: { x: -7, y: 150 },
      arrivesIn: 8300,
      arrivesPastHour: 18 * 60 + 27,
      units: { u1: 1250, u4: 40, uhero: 1 },
    },
  ])
})

// A browser copies a link as a full address.
test('reads the corners of the map, a clock of twelve hours and links as a copied page has them', () => {
  const [sent] = parseOutgoingReinforcements(
    parse(
      movement({
        site: 'https://ts1.x1.europe.travian.com',
        home: field(-200, 200),
        coordinates: ['(−200', '200)'],
        to: field(200, -200),
        icons: ['u21', 'u22'],
        counts: ['3', '0'],
        countdown: '5',
        at: ' at 2:03:09 pm',
      }),
    ),
  )
  expect(sent).toEqual({
    origin: { x: -200, y: 200 },
    destination: { x: 200, y: -200 },
    arrivesIn: 5,
    arrivesPastHour: 3 * 60 + 9,
    units: { u21: 3 },
  })
})

test('leaves every other movement alone', () => {
  const page = parse(
    ['outRaid', 'outAttack', 'inSupply', 'inReturn', ''].map((kind) => movement({ kind })).join('') +
      movement({ countdown: '60' }) +
      movement({ countdown: '90' }),
  )
  expect(parseOutgoingReinforcements(page).map((sent) => sent.arrivesIn)).toEqual([60, 90])
  expect(parseOutgoingReinforcements(parse('<p>Log in</p>'))).toEqual([])
})

test('fails loudly on a page it does not understand', () => {
  for (const changed of [
    // A map of another size, where the links would name other fields.
    { home: field(12, -34) + 401 },
    { to: 0 },
    { counts: ['1', '2'] },
    { counts: ['?', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0'] },
    { icons: ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9', 'u10', 'hero'] },
    { coordinates: ['(', ')'] },
    { countdown: '' },
    { at: ' tomorrow' },
  ]) {
    expect(() => parseOutgoingReinforcements(parse(movement(changed)))).toThrow()
  }
})

test.skipIf(!existsSync(samples))('reads the reinforcement on the saved page, and none on the others', () => {
  const page = sample('rally-point-outgoing-reinforcement')
  const own = parseOwnPlayer(page)!.villages.map(({ x, y }) => ({ x, y }))
  const sent = parseOutgoingReinforcements(page)
  // What a browser puts on the clipboard when that page is copied whole says the same.
  expect(parseOutgoingReinforcements(sample('clipboard-rally-point-outgoing-reinforcement'))).toEqual(sent)
  expect(sent).toHaveLength(1)
  expect(own).toContainEqual(sent[0]!.origin)
  expect(own).not.toContainEqual(sent[0]!.destination)
  expect(sent[0]!.arrivesIn).toBeGreaterThan(0)
  expect(sent[0]!.arrivesPastHour).toBeLessThan(3600)
  expect(Object.keys(sent[0]!.units)).not.toEqual([])
  for (const count of Object.values(sent[0]!.units)) expect(count).toBeGreaterThan(0)

  for (const other of ['dorf1', 'rally-point-incoming', 'rally-point-outgoing', 'rally-point-incoming-reinforcement']) {
    expect(parseOutgoingReinforcements(sample(other))).toEqual([])
  }
})
