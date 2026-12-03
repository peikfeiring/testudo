import { Client, Events, GatewayIntentBits } from 'discord.js'

export const bot = new Client({ intents: [GatewayIntentBits.Guilds] })
bot.once(Events.ClientReady, (ready) => console.log(`bot logged in as ${ready.user.tag}`))
