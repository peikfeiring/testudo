export type OwnPlayer = {
  name: string
  tribeId: number
  isSitter: boolean
  activeVillageId: number
  // incomingAttacks is the number of attacks on their way to the village, as the
  // village list in the game's sidebar counts them. An extension from before the
  // count was read sends none.
  villages: { id: number; name: string; x: number; y: number; incomingAttacks?: number }[]
}

type Village = { id: number; name: string; x: number; y: number; incomingAttacksAmount?: number }
type ViewData = {
  ownPlayer?: {
    name: string
    tribeId: number
    isSitter: boolean
    village: { id: number }
    villageList: (Village | { villages: Village[] })[]
  }
}

const MARKER = 'viewData:'

// Every game page carries the data its sidebar is rendered from, as a JSON object
// inside an inline script. It names the account being played, which for a sitter is
// the account they are sitting, and lists that account's villages.
// Returns null for a page without that data, such as the login page.
export function parseOwnPlayer(document: Document): OwnPlayer | null {
  for (const script of document.scripts) {
    const text = script.textContent ?? ''
    const marker = text.indexOf(MARKER)
    if (marker === -1) continue
    const own = (jsonObjectAt(text, text.indexOf('{', marker)) as ViewData).ownPlayer
    if (!own) continue
    return {
      name: own.name,
      tribeId: own.tribeId,
      isSitter: own.isSitter,
      activeVillageId: own.village.id,
      villages: own.villageList
        .flatMap((entry) => ('villages' in entry ? entry.villages : [entry]))
        .map(({ id, name, x, y, incomingAttacksAmount }) => ({
          id,
          name,
          x,
          y,
          incomingAttacks: incomingAttacksAmount,
        })),
    }
  }
  return null
}

function jsonObjectAt(text: string, start: number): unknown {
  let depth = 0
  let inString = false
  for (let at = start; at < text.length; at++) {
    const char = text[at]
    if (inString) {
      if (char === '\\') at++
      else if (char === '"') inString = false
    } else if (char === '"') inString = true
    else if (char === '{') depth++
    else if (char === '}' && --depth === 0) return JSON.parse(text.slice(start, at + 1))
  }
  throw new Error('viewData is not a complete JSON object')
}
