import { expect, test } from 'vitest'
import { arrivalTime, upkeepOf } from './units.ts'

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
