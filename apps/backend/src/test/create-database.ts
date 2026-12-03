import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'

export default async function createDatabase() {
  const url = new URL(process.env.DATABASE_URL!)
  const name = url.pathname.slice(1)

  const admin = new pg.Client({ connectionString: new URL('/postgres', url).toString() })
  await admin.connect()
  const existing = await admin.query('select 1 from pg_database where datname = $1', [name])
  if (existing.rowCount === 0) await admin.query(`create database "${name}"`)
  await admin.end()

  const db = drizzle(url.toString())
  await migrate(db, { migrationsFolder: './drizzle' })
  await db.$client.end()
}
