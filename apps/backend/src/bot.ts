import { Client, Events, GatewayIntentBits } from 'discord.js'

export async function startBot(token: string) {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] })
  client.once(Events.ClientReady, (ready) => console.log(`bot logged in as ${ready.user.tag}`))
  await client.login(token)
}
