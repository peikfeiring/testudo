import {
  ChannelType,
  DiscordAPIError,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  type APIEmbed,
} from 'discord.js'
import { bot } from './bot.ts'
import type { CallMessage } from './call-message.ts'
import { env } from './env.ts'

// View channels, send messages, embed links, read history, create public threads,
// send messages in threads: what posting and updating def calls needs.
const BOT_PERMISSIONS = '309237730304'

export const botInviteUrl = `https://discord.com/oauth2/authorize?${new URLSearchParams({
  client_id: env.discordClientId,
  scope: 'bot',
  permissions: BOT_PERMISSIONS,
})}`

export function botGuilds() {
  return bot.guilds.cache.map((guild) => ({ id: guild.id, name: guild.name }))
}

// null means the user is not in that Discord server. Any other failure throws, so
// that a Discord outage is never mistaken for everybody having left.
export async function guildMember(guildId: string, discordUserId: string) {
  // Until the bot has connected it knows no servers at all, and that must not read
  // as the user having left every one of them.
  if (env.discordBotToken && !bot.isReady()) throw new Error('the Discord bot is not connected')
  const guild = bot.guilds.cache.get(guildId)
  if (!guild) return null
  try {
    const member = await guild.members.fetch({ user: discordUserId, force: true })
    return { canManage: member.permissions.has(PermissionFlagsBits.ManageGuild) }
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember) {
      return null
    }
    throw error
  }
}

export function guildOptions(guildId: string) {
  const guild = bot.guilds.cache.get(guildId)
  if (!guild) return null
  return {
    channels: guild.channels.cache
      .filter((channel) => channel.type === ChannelType.GuildText)
      .map((channel) => ({ id: channel.id, name: channel.name })),
  }
}

async function textChannel(channelId: string) {
  const channel = await bot.channels.fetch(channelId)
  if (channel?.type !== ChannelType.GuildText) throw new Error(`${channelId} is not a text channel`)
  return channel
}

// Posts the message and mentions the given Discord users above it. Returns the id
// of the posted message, or null when no bot is running.
export async function sendCallMessage(
  channelId: string,
  message: CallMessage,
  threadName: string,
  pingUserIds: string[],
) {
  if (!bot.isReady()) return null
  const ping = pingUserIds.length
    ? {
        content: `Nearby: ${pingUserIds.map((id) => `<@${id}>`).join(' ')}`,
        allowedMentions: { users: pingUserIds },
      }
    : {}
  const sent = await (await textChannel(channelId)).send({ ...message, ...ping })
  // A server that does not let the bot open threads still gets the call.
  await sent.startThread({ name: threadName.slice(0, 100) }).catch(console.error)
  return sent.id
}

// Posts what scouts found and mentions the Discord user who asked for it. Returns
// the id of the posted message, or null when no bot is running.
export async function sendScoutReport(
  channelId: string,
  message: { embeds: APIEmbed[] },
  askedByUserId: string,
) {
  if (!bot.isReady()) return null
  const sent = await (await textChannel(channelId)).send({
    ...message,
    content: `<@${askedByUserId}> the village you asked about was scouted.`,
    allowedMentions: { users: [askedByUserId] },
  })
  return sent.id
}

// Posts a new scouting request, and mentions nobody. Returns the id of the posted
// message, or null when no bot is running.
export async function sendScoutRequest(channelId: string, message: CallMessage) {
  if (!bot.isReady()) return null
  return (await (await textChannel(channelId)).send(message)).id
}

export async function editCallMessage(channelId: string, messageId: string, message: CallMessage) {
  if (!bot.isReady()) return
  await (await textChannel(channelId)).messages.edit(messageId, message)
}
