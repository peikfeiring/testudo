import { gameworldFromUrl } from '@testudo/parsers'
import { db } from '../db/client.ts'
import { gameworlds } from '../db/schema.ts'
import { importMap } from './import.ts'

const host = process.argv[2]
const gameworld = host ? gameworldFromUrl(`https://${host}`) : null
if (!gameworld) {
  console.error('usage: pnpm gameworld:add <host>, for example ts8.x1.europe.travian.com')
  process.exit(1)
}

const [row] = await db
  .insert(gameworlds)
  .values(gameworld)
  .onConflictDoUpdate({ target: gameworlds.host, set: { speed: gameworld.speed } })
  .returning({ id: gameworlds.id, host: gameworlds.host })
console.log(`imported ${await importMap(row!)} map villages for ${row!.host}`)
await db.$client.end()
