import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { parseOwnPlayer } from './own-player.ts'
import { parseIncomingAttacks, parseOutgoingReinforcements, parseRallyPointTroops } from './rally-point.ts'
import { parseVillageStatisticsTroops } from './village-statistics.ts'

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
  mark = '',
  icons = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9', 'u10', 'uhero'],
  counts = ['1,250', '0', '0', '40', '0', '0', '0', '0', '0', '0', '1'],
  countdown = '8300',
  at = ' at 14:18:27',
} = {}) => `
<table class="troop_details ${kind}">
  <thead><tr>
    <td class="role"><a href="${site}/map?d=${home}">Hold</a></td>
    <td colspan="11" class="troopHeadline">${mark}<a href="${site}/map?d=${to}">Reinforcement for Mill</a></td>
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
    ['outRaid', 'outAttack', 'inSupply', 'inReturn', 'inAttack', 'inRaid', ''].map((kind) => movement({ kind })).join('') +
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

// An attack as the rally point of the attacked village shows it: the attacker's
// village first, a mark to colour before the link to the village it is going to,
// and no word on the troops.
const attack = (changed: Parameters<typeof movement>[0] = {}) =>
  movement({
    kind: 'inAttack',
    home: field(-55, 60),
    coordinates: ['(‭−‭55‬‬', '‭60‬)'],
    to: field(12, -34),
    mark: '<a class="markAttack"><img class="markAttack markAttack0" alt="Mark attack"></a>',
    icons: ['u21', 'u22', 'u23', 'u24', 'u25', 'u26', 'u27', 'u28', 'u29', 'u30', 'uhero'],
    counts: ['?', '?', '?', '?', '?', '?', '?', '?', '?', '?', '?'],
    ...changed,
  })

test('reads the attacks and raids on their way to the village', () => {
  const page = parse(
    attack() + attack({ kind: 'inRaid', countdown: '45', at: ' at 9:00:44 am', site: 'https://ts1.x1.europe.travian.com' }),
  )
  expect(parseIncomingAttacks(page)).toEqual([
    { origin: { x: -55, y: 60 }, target: { x: 12, y: -34 }, arrivesIn: 8300, arrivesPastHour: 18 * 60 + 27 },
    { origin: { x: -55, y: 60 }, target: { x: 12, y: -34 }, arrivesIn: 45, arrivesPastHour: 44 },
  ])
})

test('reads no attack from any other movement', () => {
  const page = parse(
    ['outRaid', 'outAttack', 'outSupply', 'inSupply', 'inReturn', ''].map((kind) => movement({ kind })).join(''),
  )
  expect(parseIncomingAttacks(page)).toEqual([])
  expect(parseIncomingAttacks(parse('<p>Log in</p>'))).toEqual([])
})

test('fails loudly on an attack it does not understand', () => {
  for (const changed of [
    { home: field(-55, 60) + 401 },
    { to: 0 },
    { coordinates: ['(', ')'] },
    { countdown: '' },
    { at: ' tomorrow' },
  ]) {
    expect(() => parseIncomingAttacks(parse(attack(changed)))).toThrow()
  }
})

test.skipIf(!existsSync(samples))('reads the attack on the saved page, and none on the others', () => {
  const page = sample('clipboard-rally-point-incoming-attack')
  const own = parseOwnPlayer(page)!.villages
  const attacks = parseIncomingAttacks(page)
  expect(attacks).toHaveLength(1)
  const attacked = own.filter(({ x, y }) => x === attacks[0]!.target.x && y === attacks[0]!.target.y)
  expect(attacked.map((village) => village.underAttack)).toEqual([true])
  expect(own.map(({ x, y }) => ({ x, y }))).not.toContainEqual(attacks[0]!.origin)
  expect(attacks[0]!.arrivesIn).toBeGreaterThan(0)
  expect(attacks[0]!.arrivesPastHour).toBeLessThan(3600)
  expect(parseOutgoingReinforcements(page)).toEqual([])

  for (const other of [
    'dorf1',
    'rally-point-incoming',
    'rally-point-outgoing',
    'rally-point-incoming-reinforcement',
    'rally-point-outgoing-reinforcement',
    'clipboard-scout-report',
  ]) {
    expect(parseIncomingAttacks(sample(other))).toEqual([])
  }
})

// Troops standing in a village, as the rally point lists them under their own
// headings: with the number of the village they stand in when that is this one,
// and with a way to send them back when they are somebody else's.
const standing = ({
  here = true,
  sendBack = false,
  icons = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9', 'u10', 'uhero'],
  counts = ['100', '0', '0', '20', '0', '0', '0', '0', '0', '0', '1'],
} = {}) => `
<table class="troop_details"${here ? ' data-did="31"' : ''}>
  <thead><tr><td class="role"><a href="/map?d=${field(12, -34)}">Hold</a></td>
    <td class="troopHeadline"><a href="/profile/7">Troops</a></td></tr></thead>
  <tbody class="units"><tr><th class="coords"></th>
    ${icons.map((icon) => `<td class="uniticon"><img class="unit ${icon}" alt="A unit"></td>`).join('')}
  </tr></tbody>
  <tbody class="units last"><tr><th>Troops</th>
    ${counts.map((count) => `<td class="unit${count === '0' ? ' none' : ''}">${count}</td>`).join('')}
  </tr></tbody>
  <tbody class="infos"><tr><th>Upkeep</th><td>
    <div class="sup">120</div>${sendBack ? '<div class="sback"><a class="arrow">Send back</a></div>' : ''}
  </td></tr></tbody>
</table>`
// The rally point's overview: its filters, and under each heading the troops it counts.
const overview = (sections: string[][], filter = '') => `
<div id="content" class="build buildRallyPoint"><div id="build" class="gid16">
  <div class="data rallyPointOverviewContainer">
    <div class="filterWrapper"><button class="iconFilter ${filter}"></button><button class="iconFilter"></button></div>
    ${sections.map((tables) => `<h4 class="spacer">Some troops (${tables.length})</h4>${tables.join('<a></a>')}`).join('')}
  </div>
</div></div>`
const few = (first: string, fourth = '0') => [first, '0', '0', fourth, '0', '0', '0', '0', '0', '0', '0']
// Everything a rally point lists at once: troops coming in, going out, standing in
// the village and standing elsewhere.
const busy = [
  [
    movement({ kind: 'inReturn', counts: few('30') }),
    // Somebody else's reinforcements on their way here, and an attack.
    movement({ kind: 'inSupply', counts: few('999') }),
    attack(),
  ],
  [
    movement({ kind: 'outRaid', counts: few('5', '7') }),
    movement({ kind: 'outSupply', counts: few('40') }),
    movement({ kind: 'outSettler', icons: ['u10'], counts: ['3'] }),
  ],
  [
    standing(),
    // Somebody else's troops standing here, and animals caught in the village.
    standing({ sendBack: true, counts: few('999') }),
    standing({ sendBack: true, icons: ['u31', 'u32'], counts: ['4', '0'] }),
  ],
  [standing({ here: false, counts: few('60') })],
]

test('adds up the troops of the village: at home, sent out, on their way back and standing elsewhere', () => {
  expect(parseRallyPointTroops(parse(overview(busy)))).toEqual({
    villageId: 31,
    units: { u1: 100 + 30 + 5 + 40 + 60, u4: 20 + 7, u10: 3, uhero: 1 },
  })
  expect(parseRallyPointTroops(parse(overview([[standing({ counts: few('0') })]])))).toEqual({
    villageId: 31,
    units: {},
  })
})

test('reads no troops from a rally point that shows only some of them, nor from another page', () => {
  expect(parseRallyPointTroops(parse(overview(busy, 'iconFilterActive')))).toBeNull()
  expect(parseRallyPointTroops(parse(movement()))).toBeNull()
  expect(parseRallyPointTroops(parse('<p>Log in</p>'))).toBeNull()
})

test('counts the troops a rally point shows when it cuts a long list short, and says they are not all', () => {
  // A heading that counts more movements than the page shows under it.
  const cutShort = overview(busy).replace(/\(3\)/, '(4)')
  expect(parseRallyPointTroops(parse(cutShort))).toEqual({
    villageId: 31,
    units: { u1: 100 + 30 + 5 + 40 + 60, u4: 20 + 7, u10: 3, uhero: 1 },
    partial: true,
  })
})

test('fails loudly on troops it cannot add up', () => {
  for (const page of [
    overview([busy[0]!, busy[1]!]),
    overview([[standing(), standing()]]),
    overview([[movement({ kind: 'outRaid', icons: ['u21'], counts: ['5'] })], [standing()]]),
    overview([[standing({ counts: few('?') })]]),
  ]) {
    expect(() => parseRallyPointTroops(parse(page))).toThrow()
  }
})

test.skipIf(!existsSync(samples))('the troops added up on the saved rally point are those the saved statistics give', () => {
  const page = sample('clipboard-rally-point-troops')
  const troops = parseRallyPointTroops(page)!
  expect(parseOwnPlayer(page)!.villages.map((village) => village.id)).toContain(troops.villageId)
  const listed = parseVillageStatisticsTroops(sample('clipboard-village-statistics-troops')).find(
    (village) => village.villageId === troops.villageId,
  )!
  // The two pages were saved a minute apart, in which a unit can be trained or lost.
  for (const unit of new Set([...Object.keys(troops.units), ...Object.keys(listed.units)])) {
    expect(Math.abs((troops.units[unit] ?? 0) - (listed.units[unit] ?? 0))).toBeLessThanOrEqual(1)
  }

  // Saved with a filter on, so with only some of the troops.
  expect(parseRallyPointTroops(sample('clipboard-rally-point-incoming-attack'))).toBeNull()
  expect(parseRallyPointTroops(sample('dorf1'))).toBeNull()
  expect(parseRallyPointTroops(sample('clipboard-village-statistics-troops'))).toBeNull()
})
