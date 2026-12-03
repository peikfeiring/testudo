function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

const publicUrl = required('PUBLIC_URL')

export const env = {
  port: Number(process.env.PORT ?? 3000),
  publicUrl,
  webUrl: process.env.WEB_URL ?? publicUrl,
  webDist: process.env.WEB_DIST,
  databaseUrl: required('DATABASE_URL'),
  discordClientId: required('DISCORD_CLIENT_ID'),
  discordClientSecret: required('DISCORD_CLIENT_SECRET'),
  discordBotToken: process.env.DISCORD_BOT_TOKEN,
  ownerDiscordUserId: process.env.OWNER_DISCORD_USER_ID,
}
