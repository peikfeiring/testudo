// Crop upkeep per hour of every unit a player can send, by tribe in the order the
// game numbers its units: u1 to u10 are the Romans, u11 to u20 the Teutons, and so
// on. Nature and the Natars hold the fourth and fifth place, and nobody sends theirs.
const UPKEEP = [
  [1, 1, 1, 2, 3, 4, 3, 6, 5, 1], // Romans
  [1, 1, 1, 1, 2, 3, 3, 6, 4, 1], // Teutons
  [1, 1, 2, 2, 2, 3, 3, 6, 4, 1], // Gauls
  null,
  null,
  [1, 1, 1, 2, 2, 3, 3, 6, 4, 1], // Egyptians
  [1, 1, 2, 2, 2, 3, 3, 6, 4, 1], // Huns
  [1, 1, 1, 1, 2, 3, 3, 6, 4, 1], // Spartans
  [1, 1, 2, 1, 2, 2, 3, 6, 4, 1], // Vikings
]
const HERO_UPKEEP = 6

// The crop upkeep of troops given as counts by the game's unit names, or null when
// one of them is no unit known here.
export function upkeepOf(units: Record<string, number>) {
  let total = 0
  for (const [name, count] of Object.entries(units)) {
    const number = /^u([1-9]\d?)$/.exec(name)
    const each =
      name === 'uhero'
        ? HERO_UPKEEP
        : number && UPKEEP[Math.floor((Number(number[1]) - 1) / 10)]?.[(Number(number[1]) - 1) % 10]
    if (!each) return null
    total += each * count
  }
  return total
}

const QUARTER_HOUR = 15 * 60

// The exact second troops arrive, from what the game page says about it. Its
// countdown, added to the time it was read, is off by however long the reading took
// to get here, and would give the same troops another arrival on every reading.
// Its clock time lacks a date and a time zone. But every time zone is a whole
// number of quarter hours from every other, so the clock's minutes and seconds
// hold in all of them, and the countdown says which quarter of an hour is meant.
export function arrivalTime(readAt: Date, arrivesIn: number, arrivesPastHour: number) {
  const about = Math.round(readAt.getTime() / 1000) + arrivesIn
  const off = (arrivesPastHour - about) % QUARTER_HOUR
  const nearest = ((off + QUARTER_HOUR * 1.5) % QUARTER_HOUR) - QUARTER_HOUR / 2
  return new Date((about + nearest) * 1000)
}
