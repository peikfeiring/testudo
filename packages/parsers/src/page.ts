// A whole number as a game page writes it: wrapped in direction marks, with a
// typographic minus and with separators between thousands.
export function whole(text: string | null | undefined) {
  const digits = (text ?? '').replace(/−/g, '-').replace(/[^\d-]/g, '')
  if (!/^-?\d+$/.test(digits)) throw new Error('a number is missing')
  return Number(digits)
}

export type Coordinates = { x: number; y: number }

// The game numbers the fields of its map row by row from the top left corner.
const MAP_RADIUS = 200
const MAP_WIDTH = 2 * MAP_RADIUS + 1

// Where a link to a field of the map leads.
export function fieldOf(link: Element | null): Coordinates {
  const field = Number(new URL(link!.getAttribute('href')!, 'https://game').searchParams.get('d'))
  if (!Number.isInteger(field) || field < 1) throw new Error('a village link names no field')
  return {
    x: ((field - 1) % MAP_WIDTH) - MAP_RADIUS,
    y: MAP_RADIUS - Math.floor((field - 1) / MAP_WIDTH),
  }
}
