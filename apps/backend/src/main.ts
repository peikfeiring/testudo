import { serve } from '@hono/node-server'
import { app } from './app.ts'
import { startBot } from './bot.ts'
import { env } from './env.ts'
import { importStaleMaps } from './map/import.ts'

serve({ fetch: app.fetch, port: env.port }, () => console.log(`backend listening on :${env.port}`))

void importStaleMaps()
setInterval(importStaleMaps, 60 * 60 * 1000)

if (env.discordBotToken) await startBot(env.discordBotToken)
else console.warn('DISCORD_BOT_TOKEN not set, bot not started')
