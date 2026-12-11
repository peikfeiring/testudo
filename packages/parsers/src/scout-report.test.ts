import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { parseOwnPlayer } from './own-player.ts'
import { parseScoutReport } from './scout-report.ts'

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
// The saved pages are not in the repository, so the test on them only runs where they exist.
const samples = join(import.meta.dirname, '../samples')
const sample = (name: string) => parse(readFileSync(join(samples, `${name}.html`), 'utf8'))

// The field of the map at these coordinates, as the game's links name it.
const field = (x: number, y: number) => (200 - y) * 401 + (x + 200) + 1
const SITE = 'https://ts1.x1.europe.travian.com'

type Troops = { names: string[]; counts: string[]; dead: string[] }

const troopTable = ({ names, counts, dead }: Troops) => `
<table>
  <tbody class="units"><tr>
    <th class="coords"></th>
    ${names.map((name, position) => `<td class="uniticon"><img class="unit u${position + 1}" alt="${name}"></td>`).join('')}
  </tr></tbody>
  <tbody class="units"><tr>
    <th><i class="troopCount_small"></i></th>
    ${counts.map((count) => `<td class="unit">${count}</td>`).join('')}
  </tr></tbody>
  <tbody class="units"><tr>
    <th><i class="troopDead_small"></i></th>
    ${dead.map((count) => `<td class="unit">${count}</td>`).join('')}
  </tr></tbody>
</table>`

const amount = (icon: string, value: string) =>
  `<div class="inlineIcon resources"><i class="${icon}"></i><span class="value">${value}</span></div>`

const SCOUTS = { names: ['Legionnaire', 'Equites Legati'], counts: ['0', '12'], dead: ['0', '2'] }
const AT_HOME = {
  names: ['Phalanx', 'Swordsman', 'Hero'],
  counts: ['1,250', '0', '1'],
  dead: ['0', '0', '0'],
}

// A report as the game shows it, with the marks it puts around numbers.
const report = ({
  scouts = [SCOUTS],
  defenders = [AT_HOME],
  target = `${SITE}/map?d=${field(-7, 150)}`,
  resources = ['‭1,250‬', '640', '0', '45,000'],
  seen = amount('building_small tribe3 type23', '200') + amount('carry half', '90'),
  time = '03.02.26, 14:05:09',
}: {
  scouts?: Troops[]
  defenders?: Troops[]
  target?: string
  resources?: string[]
  seen?: string
  time?: string
} = {}) => `
<div id="reportWrapper">
  <div class="header">
    <div class="headline"><div class="subject">Hold scouts Mill</div></div>
    <div class="time"><div class="text">${time}</div></div>
  </div>
  <div class="body">
    <div class="role attacker">
      <div class="troopHeadline"><div>
        <a class="player" href="${SITE}/profile/1">Aldric</a> from village
        <a class="village" href="${SITE}/map?d=${field(12, -34)}">Hold</a>
      </div></div>
      ${scouts.map(troopTable).join('')}
      <table class="additionalInformation"><tbody class="infos"><tr>
        <th>Resources</th>
        <td>
          <div><div class="inlineIconList resourceWrapper">
            ${['lumber', 'clay', 'iron', 'crop'].map((icon, position) => amount(icon, resources[position] ?? '')).join('')}
          </div></div>
          <div><div class="inlineIconList resourceWrapper">${seen}</div></div>
        </td>
      </tr></tbody></table>
    </div>
    <div class="role defender">
      <div class="troopHeadline"><div>
        <a class="player" href="${SITE}/profile/2">Ulf</a> from village
        <a class="village" href="${target}">Mill</a>
      </div></div>
      ${defenders.map(troopTable).join('')}
    </div>
  </div>
</div>`

test('reads what the scouts found: the village, its troops, its resources and its cranny', () => {
  expect(parseScoutReport(parse(report()))).toEqual({
    target: { x: -7, y: 150 },
    // In the time zone of the browser that reads the page, as the game writes it.
    at: new Date(2026, 1, 3, 14, 5, 9).toISOString(),
    scouts: { sent: 12, lost: 2 },
    troops: [
      { unit: 'Phalanx', count: 1250, lost: 0 },
      { unit: 'Hero', count: 1, lost: 0 },
    ],
    resources: { lumber: 1250, clay: 640, iron: 0, crop: 45000 },
    cranny: 200,
  })
})

test('counts the reinforcements standing in the village together with its own troops', () => {
  const found = parseScoutReport(
    parse(
      report({
        defenders: [
          AT_HOME,
          { names: ['Phalanx', 'Druidrider'], counts: ['50', '7'], dead: ['5', '0'] },
          { names: ['Clubswinger'], counts: ['0'], dead: ['0'] },
        ],
      }),
    ),
  )
  expect(found!.troops).toEqual([
    { unit: 'Phalanx', count: 1300, lost: 5 },
    { unit: 'Hero', count: 1, lost: 0 },
    { unit: 'Druidrider', count: 7, lost: 0 },
  ])
})

test('an empty village has no troops', () => {
  const empty = { names: ['Phalanx'], counts: ['0'], dead: ['0'] }
  expect(parseScoutReport(parse(report({ defenders: [empty] })))!.troops).toEqual([])
})

test('finds no scout report on another page, nor in the report of a raid', () => {
  expect(parseScoutReport(parse('<p>Log in</p>'))).toBeNull()
  // A raid lists what was carried off where scouts list what there is, and no cranny.
  expect(parseScoutReport(parse(report({ seen: amount('carry full', '1,210/3,000') })))).toBeNull()
})

test('fails loudly on a report it does not understand', () => {
  for (const changed of [
    { target: `${SITE}/karte` },
    { resources: ['1', '2', '3'] },
    { resources: ['1', '2', '3', '?'] },
    { seen: amount('building_small tribe3 type23', '') },
    { time: ' ' },
    // Ways of writing a date that no saved page shows, and a day that does not exist.
    { time: '02/03/26, 02:05:09 pm' },
    { time: '26/02/03, 14:05:09' },
    { time: '3.2.26, 14:05:09' },
    { time: '31.02.26, 14:05:09' },
    { time: '03.02.26, 24:05:09' },
    { scouts: [] },
    { scouts: [SCOUTS, SCOUTS] },
    { scouts: [{ ...SCOUTS, dead: ['0'] }] },
    { defenders: [{ ...AT_HOME, counts: ['?', '?', '?'] }] },
    { defenders: [{ ...AT_HOME, names: ['Phalanx', '', 'Hero'] }] },
  ]) {
    expect(() => parseScoutReport(parse(report(changed)))).toThrow()
  }
})

test.skipIf(!existsSync(join(samples, 'clipboard-scout-report.html')))(
  'reads the saved report, and none on the other saved pages',
  () => {
    const page = sample('clipboard-scout-report')
    const own = parseOwnPlayer(page)!.villages.map(({ x, y }) => ({ x, y }))
    const found = parseScoutReport(page)!
    expect(own).not.toContainEqual(found.target)
    expect(Date.parse(found.at)).toBeLessThan(Date.now())
    expect(found.scouts.sent).toBeGreaterThan(0)
    expect(found.scouts.lost).toBeLessThanOrEqual(found.scouts.sent)
    for (const amount of [...Object.values(found.resources), found.cranny]) {
      expect(amount).toBeGreaterThanOrEqual(0)
    }

    for (const other of ['dorf1', 'rally-point-incoming', 'clipboard-rally-point-outgoing-reinforcement']) {
      expect(parseScoutReport(sample(other))).toBeNull()
    }
  },
)
