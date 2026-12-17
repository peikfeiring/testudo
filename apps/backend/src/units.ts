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

// The attack, the defense against infantry and the defense against cavalry of the
// same units, as the game gives them before any smithy upgrade.
const STRENGTH = [
  // Romans
  [[40, 35, 50], [30, 65, 35], [70, 40, 25], [0, 20, 10], [120, 65, 50], [180, 80, 105], [60, 30, 75], [75, 60, 10], [50, 40, 30], [0, 80, 80]],
  // Teutons
  [[40, 20, 5], [10, 35, 60], [60, 30, 30], [0, 10, 5], [55, 100, 40], [150, 50, 75], [65, 30, 80], [50, 60, 10], [40, 60, 40], [10, 80, 80]],
  // Gauls
  [[15, 40, 50], [65, 35, 20], [0, 20, 10], [100, 25, 40], [45, 115, 55], [140, 60, 165], [50, 30, 105], [70, 45, 10], [40, 50, 50], [0, 80, 80]],
  null,
  null,
  // Egyptians
  [[10, 30, 20], [30, 55, 40], [65, 50, 20], [0, 20, 10], [50, 110, 50], [110, 120, 150], [55, 30, 95], [65, 55, 10], [40, 50, 50], [0, 80, 80]],
  // Huns
  [[35, 40, 30], [50, 30, 10], [0, 20, 10], [120, 30, 15], [110, 80, 70], [180, 60, 40], [65, 30, 90], [45, 55, 10], [50, 40, 30], [10, 80, 80]],
  // Spartans
  [[50, 35, 30], [0, 40, 22], [40, 85, 45], [90, 55, 40], [55, 120, 90], [195, 80, 75], [65, 30, 80], [50, 60, 10], [40, 60, 40], [10, 80, 80]],
  // Vikings
  [[45, 22, 5], [20, 50, 30], [70, 30, 25], [0, 10, 5], [45, 95, 100], [160, 50, 75], [65, 30, 80], [50, 60, 10], [40, 40, 60], [10, 80, 80]],
]

// How strong troops are by those values. The hero counts for nothing: its strength
// is its player's doing, and no page read here gives it.
export function forceOf(units: Record<string, number>) {
  const force = { attack: 0, defenseInfantry: 0, defenseCavalry: 0 }
  for (const [name, count] of Object.entries(units)) {
    const number = Number(/^u(\d+)$/.exec(name)?.[1])
    const [attack, infantry, cavalry] = STRENGTH[Math.floor((number - 1) / 10)]?.[(number - 1) % 10] ?? [0, 0, 0]
    force.attack += attack! * count
    force.defenseInfantry += infantry! * count
    force.defenseCavalry += cavalry! * count
  }
  return force
}

const dayAfter = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

// A group's force on each day from the first on which troops were kept for one of
// its villages until today, at most the last ninety: every village counts with the
// troops last kept for it by that day. The rows are in the order of their days,
// which are as 2026-12-17.
export function forceByDay(
  kept: { villageId: number; day: string; troops: Record<string, number> }[],
  today: string,
) {
  const days = []
  const standing = new Map<number, ReturnType<typeof forceOf>>()
  let next = 0
  for (let day = kept[0]?.day ?? dayAfter(today); day <= today; day = dayAfter(day)) {
    for (; next < kept.length && kept[next]!.day <= day; next += 1) {
      standing.set(kept[next]!.villageId, forceOf(kept[next]!.troops))
    }
    const sum = { attack: 0, defenseInfantry: 0, defenseCavalry: 0 }
    for (const force of standing.values()) {
      sum.attack += force.attack
      sum.defenseInfantry += force.defenseInfantry
      sum.defenseCavalry += force.defenseCavalry
    }
    days.push({ day, ...sum, villages: standing.size })
  }
  return days.slice(-90)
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
