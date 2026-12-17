import { expect, test } from 'vitest'
import { arrivalTime, forceByDay, forceOf, upkeepOf } from './units.ts'

test('adds up the crop upkeep of troops of any tribe', () => {
  expect(upkeepOf({ u1: 100, u4: 10, u6: 5, uhero: 1 })).toBe(100 + 20 + 20 + 6)
  expect(upkeepOf({ u18: 2, u29: 1, u51: 7, u70: 3, u76: 1, u83: 4 })).toBe(12 + 4 + 7 + 3 + 3 + 8)
  expect(upkeepOf({})).toBe(0)
})

test('knows no upkeep for what is not a unit a player sends', () => {
  for (const name of ['u0', 'u31', 'u45', 'u91', 'u100', 'u01', 'hero', 'u1 ', 'toString']) {
    expect(upkeepOf({ u1: 1, [name]: 1 })).toBeNull()
  }
})

test('adds up the attack and the two defenses of troops, and counts the hero for nothing', () => {
  // 100 Legionnaires, 10 Equites Legati and a hero.
  expect(forceOf({ u1: 100, u4: 10, uhero: 1 })).toEqual({
    attack: 4000,
    defenseInfantry: 3500 + 200,
    defenseCavalry: 5000 + 100,
  })
  // 2 Phalanxes and a Haeduan.
  expect(forceOf({ u21: 2, u26: 1 })).toEqual({ attack: 170, defenseInfantry: 140, defenseCavalry: 265 })
  expect(forceOf({})).toEqual({ attack: 0, defenseInfantry: 0, defenseCavalry: 0 })
})

test('the force of a group on a day is that of the troops last kept for each village by then', () => {
  const legionnaires = (count: number) => ({ u1: count })
  const days = forceByDay(
    [
      { villageId: 1, day: '2026-12-14', troops: legionnaires(10) },
      { villageId: 2, day: '2026-12-15', troops: legionnaires(5) },
      { villageId: 1, day: '2026-12-17', troops: legionnaires(20) },
    ],
    '2026-12-18',
  )
  expect(days.map(({ day, attack, villages }) => [day, attack, villages])).toEqual([
    ['2026-12-14', 400, 1],
    // No page that day: the village stands as it did.
    ['2026-12-15', 600, 2],
    ['2026-12-16', 600, 2],
    ['2026-12-17', 1000, 2],
    ['2026-12-18', 1000, 2],
  ])
  expect(days[0]).toEqual({ day: '2026-12-14', attack: 400, defenseInfantry: 350, defenseCavalry: 500, villages: 1 })
})

test('a group with no troops kept has no force to show, and a long history shows its last ninety days', () => {
  expect(forceByDay([], '2026-12-18')).toEqual([])
  const long = forceByDay([{ villageId: 1, day: '2026-01-01', troops: { u1: 1 } }], '2026-12-18')
  expect(long).toHaveLength(90)
  expect(long.at(-1)!.day).toBe('2026-12-18')
  expect(long[0]!.day).toBe('2026-09-20')
})

test('the arrival is the same second however late the page was read, in any time zone', () => {
  const arrival = new Date('2026-12-06T12:18:27Z')
  const pastHour = (zoneMinutes: number) => (18 * 60 + 27 + zoneMinutes * 60) % 3600
  for (const zoneMinutes of [0, 120, -300, 345, 765]) {
    for (const [countdown, late] of [[8300, 0], [8300, 2400], [8290, -900], [1, 400_000], [8300, -440_000]] as const) {
      const readAt = new Date(arrival.getTime() - countdown * 1000 + late)
      expect(arrivalTime(readAt, countdown, pastHour(zoneMinutes))).toEqual(arrival)
    }
  }
})

test('an arrival on the hour, read just before and just after a quarter', () => {
  const arrival = new Date('2026-12-31T23:00:00Z')
  expect(arrivalTime(new Date('2026-12-31T22:44:58Z'), 900, 0)).toEqual(arrival)
  expect(arrivalTime(new Date('2026-12-31T22:59:59.600Z'), 0, 0)).toEqual(arrival)
  expect(arrivalTime(new Date('2026-12-31T23:00:03Z'), 0, 0)).toEqual(arrival)
})
