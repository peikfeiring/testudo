import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { parseOwnPlayer } from './own-player.ts'

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
// The saved pages are not in the repository, so these tests only run where they exist.
const samples = join(import.meta.dirname, '../samples')
const sample = (name: string) => parse(readFileSync(join(samples, `${name}.html`), 'utf8'))

// A village in the sidebar's list, with the marks the game puts around numbers.
const entry = (id: number, name: string, x: string, y: string, marks = '') => `
<div class="dropContainer"><div class="listEntry village ${marks}" data-did="${id}">
  <a href="#"><div class="iconAndNameWrapper">
    <span class="incomingTroops" data-id="${id}"></span><span class="name" data-did="${id}">${name}</span>
  </div></a>
  <span class="coordinatesGrid">‭<span class="coordinates coordinatesWrapper"><span class="coordinateX">(‭${x}‬</span><span class="coordinatePipe">|</span><span class="coordinateY">‭${y}‬)</span></span>‬</span>
</div></div>`
const sidebar = (name: string, entries: string) => `
<div id="sidebarBoxActiveVillage" class="sidebarBox"><div class="content">
  <div class="playerName">${name}</div>
  <div id="villageName" class="boxTitle"><input class="villageInput" value="Loose"></div>
</div></div>
<div id="sidebarBoxVillageList" class="sidebarBox"><div class="content"><div class="villageList">
  <div class="groupsHeader"><span>Village groups</span><span>(2/3)</span></div>${entries}
</div></div></div>`

test('reads the account and its villages from the sidebar', () => {
  const page = parse(
    sidebar(' Tricky &lt;name&gt; ', entry(1, 'Loose', '1', '−‭1') + entry(22, 'Far &amp; away', '−200', '200')),
  )
  expect(parseOwnPlayer(page)).toEqual({
    name: 'Tricky <name>',
    villages: [
      { id: 1, name: 'Loose', x: 1, y: -1, underAttack: false },
      { id: 22, name: 'Far & away', x: -200, y: 200, underAttack: false },
    ],
  })
})

test('reads which villages the list marks as under attack', () => {
  const page = parse(
    sidebar('Aldric', entry(1, 'Hold', '1', '1', 'active attack') + entry(2, 'Mill', '2', '2', 'active')),
  )
  expect(parseOwnPlayer(page)!.villages.map((village) => village.underAttack)).toEqual([true, false])
})

test('takes the account from the sidebar and not from another player named on the page', () => {
  const page = parse(`<div class="playerName">Somebody else</div>${sidebar('Aldric', entry(1, 'Hold', '0', '0'))}`)
  expect(parseOwnPlayer(page)!.name).toBe('Aldric')
})

test('finds no account on what is not a game page', () => {
  expect(parseOwnPlayer(parse('<p>Log in</p>'))).toBeNull()
  expect(parseOwnPlayer(parse('Some text somebody had on their clipboard'))).toBeNull()
})

test('fails loudly on a sidebar it does not understand', () => {
  for (const changed of [
    sidebar('', entry(1, 'Hold', '0', '0')),
    sidebar('Aldric', ''),
    sidebar('Aldric', entry(1, 'Hold', '', '0')),
    sidebar('Aldric', entry(1, 'Hold', '0', '0').replace(' data-did="1">', '>')),
    sidebar('Aldric', entry(1, 'Hold', '0', '0').replace('class="name"', 'class="title"')),
  ]) {
    expect(() => parseOwnPlayer(parse(changed))).toThrow()
  }
})

test.skipIf(!existsSync(samples))('recognises the same account on every saved page, copied or saved', () => {
  const [first, ...rest] = [
    'dorf1',
    'rally-point-incoming',
    'rally-point-outgoing',
    'rally-point-incoming-reinforcement',
    'rally-point-outgoing-reinforcement',
    // What a browser puts on the clipboard when the whole page is copied.
    'clipboard-rally-point-outgoing-reinforcement',
  ].map((name) => parseOwnPlayer(sample(name))!)
  expect(first!.name).not.toBe('')
  for (const other of rest) {
    expect(other.name).toBe(first!.name)
    // Between the first saved pages and the last the account founded a village
    // and renamed one, so only the villages' ids hold throughout.
    const ids = other.villages.map((village) => village.id)
    for (const village of first!.villages) expect(ids).toContain(village.id)
  }
})
