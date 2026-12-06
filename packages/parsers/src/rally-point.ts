export type Coordinates = { x: number; y: number }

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

// The game numbers the fields of its map row by row from the top left corner.
const MAP_RADIUS = 200
const MAP_WIDTH = 2 * MAP_RADIUS + 1

function fieldOf(link: Element | null): Coordinates {
  const field = Number(new URL(link!.getAttribute('href')!, 'https://game').searchParams.get('d'))
  if (!Number.isInteger(field) || field < 1) throw new Error('a village link names no field')
  return {
    x: ((field - 1) % MAP_WIDTH) - MAP_RADIUS,
    y: MAP_RADIUS - Math.floor((field - 1) / MAP_WIDTH),
  }
}

// Numbers on the page come wrapped in direction marks, with a typographic minus
// and with separators between thousands.
function whole(element: Element | null | undefined) {
  const digits = element!.textContent!.replace(/−/g, '-').replace(/[^\d-]/g, '')
  if (!/^-?\d+$/.test(digits)) throw new Error('a number is missing')
  return Number(digits)
}

function unitName(icon: Element) {
  const name = [...icon.classList].find((token) => /^u(\d+|hero)$/.test(token))
  if (!name) throw new Error('a unit has no name')
  return name
}

function reinforcement(table: Element): SentReinforcement {
  const origin = {
    x: whole(table.querySelector('th.coords .coordinateX')),
    y: whole(table.querySelector('th.coords .coordinateY')),
  }
  // The destination is only given as a link to its field on the map. The player's
  // own village is given both ways, which shows whether this map is numbered as
  // assumed here before the destination is worked out the same way.
  const home = fieldOf(table.querySelector('td.role a'))
  if (home.x !== origin.x || home.y !== origin.y) {
    throw new Error('the map is not numbered as expected')
  }

  const icons = [...table.querySelectorAll('tbody.units img.unit')]
  const counts = [...table.querySelectorAll('tbody.units.last td.unit')]
  if (icons.length === 0 || icons.length !== counts.length) {
    throw new Error('units and their counts do not line up')
  }
  const units: Record<string, number> = {}
  icons.forEach((icon, position) => {
    const count = whole(counts[position])
    if (count > 0) units[unitName(icon)] = count
  })

  const countdown = table.querySelector('.timer')!.getAttribute('value') ?? ''
  const clock = /\d:(\d\d):(\d\d)/.exec(table.querySelector('.at')!.textContent!)
  if (!/^\d+$/.test(countdown) || !clock) throw new Error('the arrival time is missing')

  return {
    origin,
    destination: fieldOf(table.querySelector('td.troopHeadline a')),
    arrivesIn: Number(countdown),
    arrivesPastHour: Number(clock[1]) * 60 + Number(clock[2]),
    units,
  }
}

// The rally point's overview shows every troop movement of the village as a table
// of its own, marked with what kind of movement it is. Returns the reinforcements
// on their way out, and nothing for a page that shows none.
export const parseOutgoingReinforcements = (document: Document): SentReinforcement[] =>
  [...document.querySelectorAll('table.troop_details.outSupply')].map(reinforcement)
