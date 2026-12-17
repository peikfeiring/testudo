import { fieldOf, whole, type Coordinates } from './page.ts'

// Troops the player has sent to reinforce a village, as the rally point lists them
// while they are on their way.
export type SentReinforcement = {
  origin: Coordinates
  destination: Coordinates
  // When they arrive, as the page says it in two ways: a countdown in seconds, and
  // a time of day in the player's own time zone and format, of which the minutes
  // and seconds are kept, as seconds past the hour. Neither is an exact time alone.
  arrivesIn: number
  arrivesPastHour: number
  // How many of each unit, under the game's own name for it: u1 to u10 are the
  // units of the first tribe, u11 to u20 of the second, and uhero is the hero.
  units: Record<string, number>
}

// An attack or a raid on its way to one of the player's villages, as the rally
// point of that village lists it. The page does not say which troops are coming.
export type IncomingAttack = {
  origin: Coordinates
  target: Coordinates
  // When it lands, in the two ways a reinforcement's arrival is given.
  arrivesIn: number
  arrivesPastHour: number
}

// The troops that belong to a village, wherever they are: at home, on their way
// somewhere or back, or standing in another village.
export type VillageTroops = {
  // The village by the game's own number for it, as the village list has it.
  villageId: number
  units: Record<string, number>
  // The page left some of the village's troops out, so it has at least these.
  partial?: boolean
}

export function unitName(icon: Element) {
  const name = [...icon.classList].find((token) => /^u(\d+|hero)$/.test(token))
  if (!name) throw new Error('a unit has no name')
  return name
}

// How many of each unit a table of troops lists, leaving out those it has none of.
function unitsOf(table: Element) {
  const icons = [...table.querySelectorAll('tbody.units img.unit')]
  const counts = [...table.querySelectorAll('tbody.units.last td.unit')]
  if (icons.length === 0 || icons.length !== counts.length) {
    throw new Error('units and their counts do not line up')
  }
  const units: Record<string, number> = {}
  icons.forEach((icon, position) => {
    const count = whole(counts[position]?.textContent)
    if (count > 0) units[unitName(icon)] = count
  })
  return units
}

// The village the troops of a movement come from. Where they go is only given as a
// link to its field on the map. Where they come from is given both ways, which
// shows whether this map is numbered as assumed here before the other end is
// worked out the same way.
function originOf(table: Element) {
  const origin = {
    x: whole(table.querySelector('th.coords .coordinateX')?.textContent),
    y: whole(table.querySelector('th.coords .coordinateY')?.textContent),
  }
  const linked = fieldOf(table.querySelector('td.role a'))
  if (linked.x !== origin.x || linked.y !== origin.y) {
    throw new Error('the map is not numbered as expected')
  }
  return origin
}

function arrivalOf(table: Element) {
  const countdown = table.querySelector('.timer')?.getAttribute('value') ?? ''
  const clock = /\d:(\d\d):(\d\d)/.exec(table.querySelector('.at')?.textContent ?? '')
  if (!/^\d+$/.test(countdown) || !clock) throw new Error('the arrival time is missing')
  return { arrivesIn: Number(countdown), arrivesPastHour: Number(clock[1]) * 60 + Number(clock[2]) }
}

function reinforcement(table: Element): SentReinforcement {
  return {
    origin: originOf(table),
    destination: fieldOf(table.querySelector('td.troopHeadline a')),
    ...arrivalOf(table),
    units: unitsOf(table),
  }
}

// The rally point's overview shows every troop movement of the village as a table
// of its own, marked with what kind of movement it is. Returns the reinforcements
// on their way out, and nothing for a page that shows none.
export const parseOutgoingReinforcements = (document: Document): SentReinforcement[] =>
  [...document.querySelectorAll('table.troop_details.outSupply')].map(reinforcement)

// Returns the attacks and raids on their way to the village whose rally point this
// is, and nothing for a page that shows none. The headline of each links to the
// village it is going to, after a mark the player can colour it with.
export const parseIncomingAttacks = (document: Document): IncomingAttack[] =>
  [
    ...document.querySelectorAll('table.troop_details.inAttack, table.troop_details.inRaid'),
  ].map((table) => ({
    origin: originOf(table),
    target: fieldOf(table.querySelector('td.troopHeadline a[href]')),
    ...arrivalOf(table),
  }))

// Returns the troops that belong to the village whose rally point this is, or null
// where a filter hides some of them. The page has no such line. It lists the
// village's own troops at home, the movements to and from the village, and the
// village's troops standing elsewhere, and the troops of the village are those at
// home, those it has sent out, those on their way back and those elsewhere. The game
// cuts a long list of movements short, and then the troops are those of what it
// shows and marked as partial.
export function parseRallyPointTroops(document: Document): VillageTroops | null {
  const overview = document.querySelector('#content.buildRallyPoint .rallyPointOverviewContainer')
  // A filter that is on hides some of the troops.
  if (!overview || overview.querySelector('.iconFilterActive')) return null
  // Each heading says how many tables follow it. Fewer means that the game cut the
  // list short.
  let listed = 0
  let partial = false
  for (const part of [...overview.children, null]) {
    if (part?.matches('table.troop_details')) listed -= 1
    if (part && !part.matches('h4')) continue
    if (listed > 0) partial = true
    listed = Number(/\((\d+)\)/.exec(part?.textContent ?? '')?.[1] ?? 0)
  }

  // Troops of others standing in the village can be sent back, the village's own cannot.
  const tables = [...overview.querySelectorAll('table.troop_details')]
  const atHome = tables.filter((table) => table.hasAttribute('data-did') && !table.querySelector('.sback'))
  if (atHome.length !== 1) throw new Error('the troops at home are not as expected')
  const home = atHome[0]!
  const own = new Set([...home.querySelectorAll('tbody.units img.unit')].map(unitName))
  const elsewhere = tables.filter(
    (table) =>
      [...table.classList].some((token) => token.startsWith('out') || token === 'inReturn') ||
      (table.classList.length === 1 && !table.hasAttribute('data-did')),
  )
  const units: Record<string, number> = {}
  for (const table of [home, ...elsewhere]) {
    for (const [unit, count] of Object.entries(unitsOf(table))) {
      if (!own.has(unit)) throw new Error('troops of another tribe among the own')
      units[unit] = (units[unit] ?? 0) + count
    }
  }
  return { villageId: whole(home.getAttribute('data-did')), units, ...(partial && { partial }) }
}

