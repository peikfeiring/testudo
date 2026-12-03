import { serve } from '@hono/node-server'
import { app } from './app.ts'
import { startBot } from './bot.ts'

const port = Number(process.env.PORT ?? 3000)
serve({ fetch: app.fetch, port }, () => console.log(`backend listening on :${port}`))

const token = process.env.DISCORD_BOT_TOKEN
if (token) await startBot(token)
else console.warn('DISCORD_BOT_TOKEN not set, bot not started')
