import type { GroupSettings } from '@testudo/protocol'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import { gameworlds, groups, mapVillages, users } from './db/schema.ts'
import { signIn } from './test/sign-in.ts'

const run = crypto.randomUUID().slice(0, 8)
const GUILD = `guild-${run}`
const host = `t${run}.x1.europe.travian.com`
// The two admins manage the Discord server.
const admin = { id: `admin-${run}`, username: `aaa-${run}` }
const secondAdmin = { id: `admin-two-${run}`, username: `bbb-${run}` }
const plain = { id: `plain-${run}`, username: `ccc-${run}` }
const outsider = { id: `outsider-${run}`, username: `ddd-${run}` }
const everyone = [admin, secondAdmin, plain, outsider]
const sessions: Record<string, string> = {}
const ids: Record<string, number> = {}
let worldId: number
let groupId: number

// The bot sees the group's server, which has two text channels.
const channels = [
  { id: 'c', name: 'def' },
  { id: 'c2', name: 'war-room' },
]
const discord = vi.hoisted(() => ({ botSeesServer: true }))

vi.mock('./discord.ts', () => ({
  guildOptions: (guildId: string) =>
    guildId === GUILD && discord.botSeesServer ? { channels } : null,
  guildMember: async (guildId: string, userId: string) =>
    guildId === GUILD && !userId.startsWith('outsider')
      ? { canManage: userId.startsWith('admin') }
      : null,
}))

const as = (user: { id: string }) => ({ cookie: sessions[user.id]! })
// Listing a user's groups syncs them with Discord first.
const roleOf = async (user: { id: string }) =>
  ((await (await app.request('/api/groups', { headers: as(user) })).json()) as {
    groups: { role: string }[]
  }).groups[0]?.role
const settings = (user: { id: string }) =>
  app.request(`/api/groups/${groupId}/settings`, { headers: as(user) })
const give = (by: { id: string }, to: { id: string } | number, role: unknown) =>
  app.request(`/api/groups/${groupId}/people/${typeof to === 'number' ? to : ids[to.id]}/role`, {
    method: 'PUT',
    headers: { ...as(by), 'content-type': 'application/json' },
    body: JSON.stringify({ role }),
  })

beforeAll(async () => {
  const [world] = await db.insert(gameworlds).values({ host, speed: 1 }).returning()
  worldId = world!.id
  const [group] = await db
    .insert(groups)
    .values({
      gameworldId: worldId,
      name: 'Shield',
      discordGuildId: GUILD,
      defChannelId: 'c',
    })
    .returning()
  groupId = group!.id
  for (const user of everyone) {
    sessions[user.id] = await signIn(user)
    const [row] = await db.select().from(users).where(eq(users.discordUserId, user.id))
    ids[user.id] = row!.id
    await roleOf(user)
  }
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  for (const user of everyone) await db.delete(users).where(eq(users.discordUserId, user.id))
  await db.$client.end()
})

test('an admin sees the people in the group with their role from Discord', async () => {
  expect((await (await settings(admin)).json()) as GroupSettings).toEqual({
    allianceId: null,
    alliances: [],
    defChannelId: 'c',
    pingDistance: 30,
    scoutChannelId: null,
    channels,
    people: [
      { userId: ids[admin.id], name: admin.username, discordRole: 'admin', givenRole: null, defender: false },
      { userId: ids[secondAdmin.id], name: secondAdmin.username, discordRole: 'admin', givenRole: null, defender: false },
      { userId: ids[plain.id], name: plain.username, discordRole: 'member', givenRole: null, defender: false },
    ],
  })
})

test('an admin is offered the alliances on the map, and sees which one the group is linked to', async () => {
  const village = { gameworldId: worldId, y: 0, name: 'v', population: 100 }
  await db.insert(mapVillages).values([
    { ...village, x: 1, travianPlayerId: 101, playerName: 'Aldric', travianAllianceId: 7, allianceTag: 'WALL' },
    { ...village, x: 2, travianPlayerId: 101, playerName: 'Aldric', travianAllianceId: 7, allianceTag: 'WALL' },
    { ...village, x: 3, travianPlayerId: 102, playerName: 'Bera', travianAllianceId: 7, allianceTag: 'WALL' },
    { ...village, x: 4, travianPlayerId: 103, playerName: 'Cassian', travianAllianceId: 9, allianceTag: 'GATE' },
    { ...village, x: 5, travianPlayerId: 104, playerName: 'Dagny', travianAllianceId: 0, allianceTag: '' },
  ])
  await app.request(`/api/groups/${groupId}/alliance`, {
    method: 'PUT',
    headers: { ...as(admin), 'content-type': 'application/json' },
    body: JSON.stringify({ allianceId: 7 }),
  })

  expect((await (await settings(admin)).json()) as GroupSettings).toMatchObject({
    allianceId: 7,
    alliances: [
      { id: 9, tag: 'GATE', players: 1 },
      { id: 7, tag: 'WALL', players: 2 },
    ],
  })
})

test('an admin moves def calls to another channel and sets how near a defender must be to be pinged', async () => {
  const change = (user: { id: string }, body: unknown) =>
    app.request(`/api/groups/${groupId}/def-calls`, {
      method: 'PUT',
      headers: { ...as(user), 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const saved = async () => {
    const { defChannelId, pingDistance } = (await (await settings(admin)).json()) as GroupSettings
    return { defChannelId, pingDistance }
  }

  expect((await change(admin, { defChannelId: 'c2', pingDistance: 12 })).status).toBe(204)
  expect(await saved()).toEqual({ defChannelId: 'c2', pingDistance: 12 })

  expect((await change(plain, { defChannelId: 'c', pingDistance: 30 })).status).toBe(403)
  expect((await change(outsider, { defChannelId: 'c', pingDistance: 30 })).status).toBe(403)
  for (const unknown of [
    { defChannelId: 'not-a-channel', pingDistance: 30 },
    { defChannelId: 'c', pingDistance: 0 },
    { defChannelId: 'c', pingDistance: 601 },
    { defChannelId: 'c', pingDistance: 2.5 },
    { defChannelId: 'c', pingDistance: '30' },
    { defChannelId: 'c' },
    { pingDistance: 30 },
    null,
  ]) {
    expect((await change(admin, unknown)).status).toBe(400)
  }
  expect(await saved()).toEqual({ defChannelId: 'c2', pingDistance: 12 })

  // While the bot cannot see the server, the distance can still change but the channel cannot.
  discord.botSeesServer = false
  expect(((await (await settings(admin)).json()) as GroupSettings).channels).toBeNull()
  expect((await change(admin, { defChannelId: 'c', pingDistance: 30 })).status).toBe(400)
  expect((await change(admin, { defChannelId: 'c2', pingDistance: 30 })).status).toBe(204)
  discord.botSeesServer = true

  expect((await change(admin, { defChannelId: 'c', pingDistance: 30 })).status).toBe(204)
  expect(await saved()).toEqual({ defChannelId: 'c', pingDistance: 30 })
})

test('an admin marks who is a defender, themself included', async () => {
  const mark = (by: { id: string }, who: { id: string } | number, defender: unknown) =>
    app.request(`/api/groups/${groupId}/people/${typeof who === 'number' ? who : ids[who.id]}/defender`, {
      method: 'PUT',
      headers: { ...as(by), 'content-type': 'application/json' },
      body: JSON.stringify({ defender }),
    })
  const defenders = async () =>
    ((await (await settings(admin)).json()) as GroupSettings).people
      .filter((person) => person.defender)
      .map((person) => person.name)

  expect((await mark(admin, plain, true)).status).toBe(204)
  expect((await mark(admin, admin, true)).status).toBe(204)
  expect(await defenders()).toEqual([admin.username, plain.username])

  expect((await mark(plain, plain, false)).status).toBe(403)
  expect((await mark(admin, outsider, true)).status).toBe(404)
  expect((await mark(admin, 999999999, true)).status).toBe(404)
  expect((await mark(admin, plain, 'yes')).status).toBe(400)
  expect(await defenders()).toEqual([admin.username, plain.username])

  expect((await mark(admin, plain, false)).status).toBe(204)
  expect((await mark(admin, admin, false)).status).toBe(204)
  expect(await defenders()).toEqual([])
})

test('only an admin of the group sees its settings', async () => {
  expect((await settings(plain)).status).toBe(403)
  expect((await settings(outsider)).status).toBe(403)
  expect((await app.request(`/api/groups/${groupId}/settings`)).status).toBe(401)
})

test('a role added by hand counts, survives the next sync with Discord, and can be taken back', async () => {
  expect((await give(admin, plain, 'def_leader')).status).toBe(204)
  expect(await roleOf(plain)).toBe('def_leader')
  expect(await roleOf(plain)).toBe('def_leader')

  expect((await give(admin, plain, 'admin')).status).toBe(204)
  expect(await roleOf(plain)).toBe('admin')
  const { people } = (await (await settings(plain)).json()) as GroupSettings
  expect(people.find((person) => person.userId === ids[plain.id])).toMatchObject({
    discordRole: 'member',
    givenRole: 'admin',
  })

  expect((await give(admin, plain, null)).status).toBe(204)
  expect(await roleOf(plain)).toBe('member')
  expect((await settings(plain)).status).toBe(403)
})

test('a role added by hand never lowers the role from Discord', async () => {
  expect((await give(admin, secondAdmin, 'def_leader')).status).toBe(204)
  expect(await roleOf(secondAdmin)).toBe('admin')
  await give(admin, secondAdmin, null)
})

test('refuses anyone but an admin, an admin changing their own role, a stranger and an unknown role', async () => {
  expect((await give(plain, secondAdmin, 'def_leader')).status).toBe(403)
  expect((await give(outsider, plain, 'def_leader')).status).toBe(403)
  expect((await give(admin, admin, 'def_leader')).status).toBe(400)
  expect((await give(admin, outsider, 'def_leader')).status).toBe(404)
  expect((await give(admin, 999999999, 'def_leader')).status).toBe(404)
  for (const unknown of ['member', 'owner', undefined, 1]) {
    expect((await give(admin, plain, unknown)).status).toBe(400)
  }
  expect(await roleOf(plain)).toBe('member')
})

test('an admin picks a channel of its own for scout reports, and can put them back with the def calls', async () => {
  const change = (user: { id: string }, body: unknown) =>
    app.request(`/api/groups/${groupId}/scouting`, {
      method: 'PUT',
      headers: { ...as(user), 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const saved = async () =>
    ((await (await settings(admin)).json()) as GroupSettings).scoutChannelId

  expect((await change(admin, { scoutChannelId: 'c2' })).status).toBe(204)
  expect(await saved()).toBe('c2')

  expect((await change(plain, { scoutChannelId: 'c' })).status).toBe(403)
  expect((await change(outsider, { scoutChannelId: 'c' })).status).toBe(403)
  for (const unknown of [{ scoutChannelId: 'not-a-channel' }, { scoutChannelId: 7 }, {}, null]) {
    expect((await change(admin, unknown)).status).toBe(400)
  }
  expect(await saved()).toBe('c2')

  expect((await change(admin, { scoutChannelId: null })).status).toBe(204)
  expect(await saved()).toBeNull()
})
