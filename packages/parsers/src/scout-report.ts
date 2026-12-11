import { fieldOf, whole, type Coordinates } from './page.ts'

// What scouts found in a village, as their report says it.
export type ScoutReport = {
  target: Coordinates
  // When the scouts were there, as an ISO instant.
  at: string
  scouts: { sent: number; lost: number }
  // The troops in the village, each kind under the name the page gives it, which is
  // in the player's language. Kinds of which there were none are left out.
  troops: { unit: string; count: number; lost: number }[]
  resources: { lumber: number; clay: number; iron: number; crop: number }
  // How much of each resource the village's crannies hide from a raid.
  cranny: number
}

// A report lists troops as a table: a row of unit icons, a row of how many there
// were and a row of how many died.
function troopsOf(table: Element) {
  const icons = [...table.querySelectorAll('img.unit')]
  const row = (mark: string) => [
    ...(table.querySelector(`i.${mark}`)?.closest('tr')?.querySelectorAll('td.unit') ?? []),
  ]
  const counts = row('troopCount_small')
  const dead = row('troopDead_small')
  if (icons.length === 0 || counts.length !== icons.length || dead.length !== icons.length) {
    throw new Error('units and their counts do not line up')
  }
  return icons.map((icon, position) => {
    const unit = icon.getAttribute('alt')?.trim()
    if (!unit) throw new Error('a unit has no name')
    return {
      unit,
      count: whole(counts[position]?.textContent),
      lost: whole(dead[position]?.textContent),
    }
  })
}

// The report dates itself in the time zone the game holds for the player, which it
// takes from their browser. The page is read in that same browser, so its time zone
// is the one to read the date in. Only the one way of writing a date that a saved
// page shows is read, day.month.year: a date read wrongly would be worse than none.
function instant(written: string | null | undefined) {
  const parts = /^(\d\d)\.(\d\d)\.(\d\d), (\d\d):(\d\d):(\d\d)$/.exec(written?.trim() ?? '')
  if (!parts) throw new Error('the date of the report is not written as expected')
  const [day, month, year, hour, minute, second] = parts.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  const at = new Date(2000 + year, month - 1, day, hour, minute, second)
  // A date that does not exist, like the 31st of a short month, rolls over to another.
  if (at.getMonth() !== month - 1 || at.getDate() !== day || at.getHours() !== hour) {
    throw new Error('the date of the report does not exist')
  }
  return at.toISOString()
}

const troopTables = (side: Element | null) =>
  [...(side?.querySelectorAll('table') ?? [])].filter((table) => table.querySelector('img.unit'))

// Returns what the scouts found, or null for a page that is not a report of scouts
// who looked at a village's resources and troops. A report of scouts who looked at
// its defenses is not read yet: no saved page shows one.
export function parseScoutReport(document: Document): ScoutReport | null {
  const report = document.querySelector('#reportWrapper')
  const found = report?.querySelector('.role.attacker table.additionalInformation')
  // Only scouts see the cranny, type 23 of the game's buildings. A raid's report
  // lists resources in the same place, as what was carried off.
  if (!report || !found?.querySelector('i.building_small.type23')) return null
  const value = (icon: string) => whole(found.querySelector(`i.${icon} + .value`)?.textContent)

  const [sent, ...others] = troopTables(report.querySelector('.role.attacker'))
  if (!sent || others.length > 0) throw new Error('the scouts are not listed as expected')
  const scouts = troopsOf(sent)

  // Reinforcements stand in the village as tables of their own, and troops of one
  // kind can be in several.
  const troops = new Map<string, { unit: string; count: number; lost: number }>()
  for (const table of troopTables(report.querySelector('.role.defender'))) {
    for (const { unit, count, lost } of troopsOf(table)) {
      if (count === 0) continue
      const known = troops.get(unit) ?? { unit, count: 0, lost: 0 }
      troops.set(unit, { unit, count: known.count + count, lost: known.lost + lost })
    }
  }

  return {
    target: fieldOf(report.querySelector('.role.defender .troopHeadline a.village')),
    at: instant(report.querySelector('.header .time')?.textContent),
    scouts: {
      sent: scouts.reduce((sum, unit) => sum + unit.count, 0),
      lost: scouts.reduce((sum, unit) => sum + unit.lost, 0),
    },
    troops: [...troops.values()],
    resources: {
      lumber: value('lumber'),
      clay: value('clay'),
      iron: value('iron'),
      crop: value('crop'),
    },
    cranny: value('building_small.type23'),
  }
}
