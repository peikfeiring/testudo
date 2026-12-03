import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import { gameworlds, groups, memberships, users } from './db/schema.ts'
import { signIn } from './test/sign-in.ts'

// A made-up Discord: which servers the bot is in, and who is in them with what.
type Member = { roleIds: string[]; canManage: boolean }
const discord = vi.hoisted(() => ({
  guilds: [] as { id: string; name: string }[],
  members: new Map<string, { roleIds: string[]; canManage: boolean }>(),
}))
vi.mock('./discord.ts', () => ({
  botInviteUrl: 'https://discord.example/invite',
  botGuilds: () => discord.guilds,
  guildMember: async (guildId: string, userId: string) =>
    discord.members.get(`${guildId}:${userId}`) ?? null,
  guildOptions: (guildId: string) =>
    discord.guilds.some((guild) => guild.id === guildId)
      ? {
          channels: [{ id: `${guildId}-def`, name: 'def' }],
          roles: [{ id: `${guildId}-leader`, name: 'Def leader' }],
        }
      : null,
}))
vi.mock('./map/import.ts', () => ({ importStaleMaps: async () => {} }))

const run = crypto.randomUUID().slice(0, 8)
const world = (n: number) => `t${run}w${n}.x1.europe.travian.com`
const [ALPHA, BETA] = [`alpha-${run}`, `beta-${run}`]
const admin = { id: `admin-${run}`, username: 'admin' }
const leader = { id: `leader-${run}`, username: 'leader' }
const plain = { id: `plain-${run}`, username: 'plain' }
const sessions: Record<string, string> = {}

const join = (guildId: string, user: { id: string }, member: Partial<Member> = {}) =>
  discord.members.set(`${guildId}:${user.id}`, { roleIds: [], canManage: false, ...member })

const get = (path: string, user: { id: string }) =>
  app.request(path, { headers: { cookie: sessions[user.id]! } })
const createGroup = (
  user: { id: string },
  guildId: string,
  gameworld: string,
  name = 'Group',
  defLeaderRoleId = `${guildId}-leader`,
) =>
  app.request('/api/groups', {
    method: 'POST',
    headers: { cookie: sessions[user.id]!, 'content-type': 'application/json' },
    body: JSON.stringify({
      name,
      guildId,
      gameworld,
      defChannelId: `${guildId}-def`,
      defLeaderRoleId,
    }),
  })
const myGroups = async (user: { id: string }) =>
  (await (await get('/api/groups', user)).json()) as {
    groups: { name: string; gameworld: string; role: string }[]
    conflicts: { group: string; keptGroup: string }[]
  }

beforeAll(async () => {
  for (const user of [admin, leader, plain]) sessions[user.id] = await signIn(user)
  await db
    .update(users)
    .set({ canCreateGroups: true })
    .where(inArray(users.discordUserId, [admin.id, plain.id]))
})

beforeEach(() => {
  discord.guilds = [
    { id: ALPHA, name: 'Alpha' },
    { id: BETA, name: 'Beta' },
  ]
  discord.members.clear()
  join(ALPHA, admin, { canManage: true })
  join(BETA, admin, { canManage: true })
})

afterAll(async () => {
  const ids = (
    await db
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.discordUserId, [admin.id, leader.id, plain.id]))
  ).map((user) => user.id)
  await db.delete(memberships).where(inArray(memberships.userId, ids))
  await db.delete(users).where(inArray(users.id, ids))
  for (const n of [1, 2, 3]) await db.delete(gameworlds).where(eq(gameworlds.host, world(n)))
  await db.$client.end()
})

test('offers only the Discord servers the user can manage', async () => {
  join(ALPHA, plain)
  const forAdmin = (await (await get('/api/discord/guilds', admin)).json()) as { guilds: unknown[] }
  const forPlain = (await (await get('/api/discord/guilds', plain)).json()) as { guilds: unknown[] }
  expect(forAdmin.guilds).toHaveLength(2)
  expect(forPlain.guilds).toEqual([])
  expect((await get(`/api/discord/guilds/${ALPHA}/options`, plain)).status).toBe(403)
  expect((await get(`/api/discord/guilds/${ALPHA}/options`, admin)).status).toBe(200)
})

test('managing a Discord server is not enough without the right to create groups', async () => {
  join(ALPHA, leader, { canManage: true })
  const res = await createGroup(leader, ALPHA, world(1))
  expect(res.status).toBe(403)
  expect(((await res.json()) as { error: string }).error).toContain('right to create groups')
  expect((await get('/api/discord/guilds', leader)).status).toBe(403)
})

test('a member without the manage permission cannot create a group', async () => {
  join(ALPHA, plain)
  expect((await createGroup(plain, ALPHA, world(1))).status).toBe(403)
})

test('refuses a gameworld address, channel or role that is not real', async () => {
  expect((await createGroup(admin, ALPHA, 'example.com')).status).toBe(400)
  const res = await app.request('/api/groups', {
    method: 'POST',
    headers: { cookie: sessions[admin.id]!, 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Group',
      guildId: ALPHA,
      gameworld: world(1),
      defChannelId: `${BETA}-def`,
      defLeaderRoleId: `${ALPHA}-leader`,
    }),
  })
  expect(res.status).toBe(400)
})

test('one Discord server can hold a group per gameworld, but not two on the same one', async () => {
  expect((await createGroup(admin, ALPHA, world(1), 'Alpha one')).status).toBe(201)
  expect((await createGroup(admin, ALPHA, `https://${world(2)}/dorf1.php`, 'Alpha two')).status).toBe(201)
  expect((await createGroup(admin, ALPHA, world(1), 'Again')).status).toBe(409)

  expect((await myGroups(admin)).groups).toEqual([
    { id: expect.any(Number), name: 'Alpha one', gameworld: world(1), role: 'admin' },
    { id: expect.any(Number), name: 'Alpha two', gameworld: world(2), role: 'admin' },
  ])
})

test('members get their role from Discord, and lose the group when they leave the server', async () => {
  join(ALPHA, leader, { roleIds: [`${ALPHA}-leader`] })
  join(ALPHA, plain)
  expect((await myGroups(leader)).groups.map((group) => group.role)).toEqual(['def_leader', 'def_leader'])
  expect((await myGroups(plain)).groups.map((group) => group.role)).toEqual(['member', 'member'])

  discord.members.delete(`${ALPHA}:${plain.id}`)
  expect((await myGroups(plain)).groups).toEqual([])
})

test('without a def leader role, every member is a def leader', async () => {
  expect((await createGroup(admin, BETA, world(3), 'Beta open', '')).status).toBe(201)
  join(BETA, plain)
  const beta = (await myGroups(plain)).groups.filter((group) => group.name === 'Beta open')
  expect(beta.map((group) => group.role)).toEqual(['def_leader'])
  discord.members.delete(`${BETA}:${plain.id}`)
})

test('a member of two Discord servers with groups on one gameworld stays in the first', async () => {
  join(ALPHA, plain)
  expect((await myGroups(plain)).groups.map((group) => group.name)).toEqual(['Alpha one', 'Alpha two'])

  expect((await createGroup(admin, BETA, world(1), 'Beta one')).status).toBe(201)
  join(BETA, plain)
  const { groups, conflicts } = await myGroups(plain)
  expect(groups.map((group) => group.name)).toEqual(['Alpha one', 'Alpha two', 'Beta open'])
  expect(conflicts).toEqual([{ group: 'Beta one', keptGroup: 'Alpha one' }])
})

test('the database itself refuses a second group on the same gameworld', async () => {
  const [user] = await db.select().from(users).where(eq(users.discordUserId, plain.id))
  const [alphaOne] = await db.select().from(memberships).where(eq(memberships.userId, user!.id))
  const [other] = await db.select().from(groups).where(eq(groups.discordGuildId, BETA))
  await expect(
    db.insert(memberships).values({ ...alphaOne!, groupId: other!.id }),
  ).rejects.toThrow()
})
