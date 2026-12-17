// The names of the units a player can have, by tribe in the order the game numbers
// them: u1 to u10 are the Romans, u11 to u20 the Teutons, and so on. Nature and the
// Natars hold the fourth and fifth place, and no player has their units.
const NAMES = [
  ['Legionnaire', 'Praetorian', 'Imperian', 'Equites Legati', 'Equites Imperatoris', 'Equites Caesaris', 'Battering Ram', 'Fire Catapult', 'Senator', 'Settler'],
  ['Clubswinger', 'Spearman', 'Axeman', 'Scout', 'Paladin', 'Teutonic Knight', 'Ram', 'Catapult', 'Chief', 'Settler'],
  ['Phalanx', 'Swordsman', 'Pathfinder', 'Theutates Thunder', 'Druidrider', 'Haeduan', 'Ram', 'Trebuchet', 'Chieftain', 'Settler'],
  null,
  null,
  ['Slave Militia', 'Ash Warden', 'Khopesh Warrior', 'Sopdu Explorer', 'Anhur Guard', 'Resheph Chariot', 'Ram', 'Stone Catapult', 'Nomarch', 'Settler'],
  ['Mercenary', 'Bowman', 'Spotter', 'Steppe Rider', 'Marksman', 'Marauder', 'Ram', 'Catapult', 'Logades', 'Settler'],
  ['Hoplite', 'Sentinel', 'Shieldsman', 'Twinsteel Therion', 'Elpida Rider', 'Corinthian Crusher', 'Ram', 'Ballista', 'Ephor', 'Settler'],
  ['Thrall', 'Shield Maiden', 'Berserker', "Heimdall's Eye", 'Huskarl Rider', "Valkyrie's Blessing", 'Ram', 'Catapult', 'Jarl', 'Settler'],
]

// What each unit fights with or is for, in the same order: the drawing that stands
// for it where there is no room for its name.
export type Glyph =
  | 'sword'
  | 'swords'
  | 'shield'
  | 'spear'
  | 'axe'
  | 'club'
  | 'bow'
  | 'eye'
  | 'horse'
  | 'horseShield'
  | 'horseLance'
  | 'horseBow'
  | 'ram'
  | 'catapult'
  | 'crown'
  | 'wagon'
  | 'hero'

const SIEGE_AND_SETTLING: Glyph[] = ['ram', 'catapult', 'crown', 'wagon']
const GLYPHS: (Glyph[] | null)[] = [
  ['sword', 'shield', 'swords', 'eye', 'horse', 'horseLance', ...SIEGE_AND_SETTLING],
  ['club', 'spear', 'axe', 'eye', 'horseShield', 'horseLance', ...SIEGE_AND_SETTLING],
  ['shield', 'sword', 'eye', 'horse', 'horseShield', 'horseLance', ...SIEGE_AND_SETTLING],
  null,
  null,
  ['club', 'shield', 'sword', 'eye', 'horseShield', 'horseLance', ...SIEGE_AND_SETTLING],
  ['sword', 'bow', 'eye', 'horse', 'horseBow', 'horseLance', ...SIEGE_AND_SETTLING],
  ['spear', 'eye', 'shield', 'swords', 'horse', 'horseLance', ...SIEGE_AND_SETTLING],
  ['club', 'shield', 'axe', 'eye', 'horseShield', 'horseLance', ...SIEGE_AND_SETTLING],
]

const numberOf = (unit: string) => (unit === 'uhero' ? Infinity : Number(unit.slice(1)))

// Troops as a list to read, in the order the game shows its units, the hero last.
export const namedUnits = (units: Record<string, number>) =>
  Object.entries(units)
    .sort(([a], [b]) => numberOf(a) - numberOf(b))
    .map(([unit, count]) => {
      const tribe = Math.floor((numberOf(unit) - 1) / 10)
      const place = (numberOf(unit) - 1) % 10
      return {
        unit,
        count,
        name: unit === 'uhero' ? 'Hero' : (NAMES[tribe]?.[place] ?? unit),
        glyph: unit === 'uhero' ? ('hero' as const) : (GLYPHS[tribe]?.[place] ?? ('sword' as const)),
      }
    })
