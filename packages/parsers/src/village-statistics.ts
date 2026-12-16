import { whole } from './page.ts'
import { unitName, type VillageTroops } from './rally-point.ts'

// Returns the troops that belong to each of the player's villages, from the page
// of village statistics that lists them: its troops tab, under "Own troops". The
// other lists under that tab look the same and count other things, such as the
// troops standing in each village, so nothing is read from them.
export function parseVillageStatisticsTroops(document: Document): VillageTroops[] {
  const content = document.querySelector('#content.village3Troops')
  if (!content) return []
  const list = content.querySelector('.container.active .favor')
  if (!list) throw new Error('no list of troops is marked as the one shown')
  if (!list.classList.contains('favorKeyown')) return []

  const units = [...content.querySelectorAll('#troops thead img.unit')].map(unitName)
  const rows = [...content.querySelectorAll('#troops tbody tr')].filter((row) =>
    row.querySelector('td.villageName a'),
  )
  if (units.length === 0 || rows.length === 0) throw new Error('the table of troops is missing')
  return rows.map((row) => {
    const link = row.querySelector('td.villageName a')!.getAttribute('href')!
    const counts = [...row.querySelectorAll('td:not(.villageName)')]
    if (counts.length !== units.length) throw new Error('units and their counts do not line up')
    const troops: Record<string, number> = {}
    units.forEach((unit, position) => {
      const count = whole(counts[position]!.textContent)
      if (count > 0) troops[unit] = count
    })
    return {
      villageId: whole(new URL(link, 'https://game').searchParams.get('newdid')),
      units: troops,
    }
  })
}
