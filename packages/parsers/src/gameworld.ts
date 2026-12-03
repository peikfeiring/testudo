export type Gameworld = { host: string; speed: number }

const GAMEWORLD_HOST = /^[a-z0-9-]+\.x(\d+)\.[a-z0-9-]+\.travian\.com$/

export function gameworldFromUrl(url: string): Gameworld | null {
  const host = new URL(url).hostname
  const match = GAMEWORLD_HOST.exec(host)
  if (!match) return null
  return { host, speed: Number(match[1]) }
}
