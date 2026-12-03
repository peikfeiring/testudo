export type MapVillage = {
  x: number
  y: number
  name: string
  travianPlayerId: number
  playerName: string
  travianAllianceId: number | null
  allianceTag: string | null
  population: number
}

const PREFIX = 'INSERT INTO `x_world` VALUES ('
const SUFFIX = ');'

// Format checked against ts8.x1.europe.travian.com/map.sql on 2026-12-03. Columns:
// field id, x, y, tribe, village id, village name, player id, player name,
// alliance id, alliance tag, population, then five columns this tool does not use.
export function parseMapSql(sql: string): MapVillage[] {
  return sql
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map(parseLine)
}

function parseLine(line: string, index: number): MapVillage {
  const fail = (why: string) => new Error(`map export line ${index + 1}: ${why}`)
  if (!line.startsWith(PREFIX) || !line.endsWith(SUFFIX)) throw fail('not an x_world insert')

  const values = splitValues(line.slice(PREFIX.length, -SUFFIX.length))
  if (!values || values.length < 11) throw fail('could not read the values')
  const int = (position: number) => {
    const number = Number(values[position])
    if (!Number.isInteger(number)) throw fail(`value ${position + 1} is not a whole number`)
    return number
  }

  const allianceId = int(8)
  return {
    x: int(1),
    y: int(2),
    name: values[5]!,
    travianPlayerId: int(6),
    playerName: values[7]!,
    travianAllianceId: allianceId === 0 ? null : allianceId,
    allianceTag: allianceId === 0 ? null : values[9]!,
    population: int(10),
  }
}

function splitValues(tuple: string): string[] | null {
  const values: string[] = []
  let at = 0
  while (at <= tuple.length) {
    const read = tuple[at] === "'" ? readString(tuple, at + 1) : readBare(tuple, at)
    if (!read) return null
    values.push(read.value)
    at = read.end + 1
  }
  return values
}

function readBare(tuple: string, start: number) {
  const comma = tuple.indexOf(',', start)
  const end = comma === -1 ? tuple.length : comma
  return { value: tuple.slice(start, end), end }
}

function readString(tuple: string, start: number) {
  let value = ''
  let at = start
  while (at < tuple.length) {
    const char = tuple[at]!
    const next = tuple[at + 1]
    if (char === '\\' || (char === "'" && next === "'")) {
      value += next ?? ''
      at += 2
    } else if (char === "'") {
      return next === undefined || next === ',' ? { value, end: at + 1 } : null
    } else {
      value += char
      at += 1
    }
  }
  return null
}
