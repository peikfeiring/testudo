import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { Events } from 'discord.js'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { app } from './app.ts'
import { bot } from './bot.ts'
import { onInteraction } from './call-buttons.ts'
import { closeLandedCalls } from './calls.ts'
import { db } from './db/client.ts'
import { env } from './env.ts'
import { importStaleMaps } from './map/import.ts'

await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) })

serve({ fetch: app.fetch, port: env.port }, () => console.log(`backend listening on :${env.port}`))

void importStaleMaps()
setInterval(importStaleMaps, 60 * 60 * 1000)
setInterval(() => closeLandedCalls().catch(console.error), 10 * 1000)

bot.on(Events.InteractionCreate, (interaction) => onInteraction(interaction).catch(console.error))
if (env.discordBotToken) await bot.login(env.discordBotToken)
else console.warn('DISCORD_BOT_TOKEN not set, bot not started')
