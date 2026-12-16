import { whole } from './page.ts'

export type OwnPlayer = {
  name: string
  // underAttack is whether the village list marks the village as having attacks on
  // their way. The list does not say how many.
  villages: { id: number; name: string; x: number; y: number; underAttack: boolean }[]
}

// Every game page names the account being played in its sidebar, which for a sitter
// is the account they are sitting, and lists that account's villages there.
// Returns null for a page without a sidebar, such as the login page, and for
// anything that is not a game page at all.
export function parseOwnPlayer(document: Document): OwnPlayer | null {
  const name = document.querySelector('#sidebarBoxActiveVillage .playerName')?.textContent?.trim()
  const entries = [...document.querySelectorAll('#sidebarBoxVillageList .listEntry.village')]
  if (!name && entries.length === 0) return null
  if (!name || entries.length === 0) throw new Error('the sidebar is not as expected')
  return {
    name,
    villages: entries.map((entry) => ({
      id: whole(entry.getAttribute('data-did')),
      name: entry.querySelector('.name')!.textContent!.trim(),
      x: whole(entry.querySelector('.coordinateX')?.textContent),
      y: whole(entry.querySelector('.coordinateY')?.textContent),
      underAttack: entry.classList.contains('attack'),
    })),
  }
}
