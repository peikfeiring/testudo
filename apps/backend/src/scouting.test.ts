import type { IngestResult, ScoutRequest } from '@testudo/protocol'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { app } from './app.ts'
import { db } from './db/client.ts'
import { gameworlds, groups, mapVillages, memberships, scoutRequests, users } from './db/schema.ts'
import { signIn } from './test/sign-in.ts'

const run = crypto.randomUUID().slice(0, 8)
const GUILD = `guild-${run}`

const discord = vi.hoisted(() => ({ sendScoutReport: vi.fn(), sendScoutRequest: vi.fn() }))

// A made-up Discord server: everyone but the outsider is in it.
vi.mock('./discord.ts', () => ({
  ...discord,
  guildMember: async (guildId: string, userId: string) =>
    guildId !== GUILD || userId.startsWith('outsider') ? null : { canManage: false },
}))

const host = `t${run}.x1.europe.travian.com`
const asker = { id: `asker-${run}`, username: 'asker' }
const scout = { id: `scout-${run}`, username: 'scout' }
const other = { id: `other-${run}`, username: 'other' }
const leader = { id: `leader-${run}`, username: 'leader' }
const outsider = { id: `outsider-${run}`, username: 'outsider' }
const everyone = [asker, scout, other, leader, outsider]
const sessions: Record<string, string> = {}
let groupId: number

const request = (user: { id: string }, method: string, path: string, body?: unknown) =>
  app.request(`/api/scouting${path}`, {
    method,
    headers: { cookie: sessions[user.id]!, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const ask = (user: { id: string }, wish: Record<string, unknown> = {}) =>
  request(user, 'POST', '', { groupId, x: 55, y: -66, kind: 'resources', ...wish })
const asked = async (user: { id: string }, wish: Record<string, unknown> = {}) =>
  (await (await ask(user, wish)).json()) as ScoutRequest
const open = async (user: { id: string }) =>
  ((await (await request(user, 'GET', `?group=${groupId}`)).json()) as { requests: ScoutRequest[] })
    .requests
const errorOf = async (res: Response) => ((await res.json()) as { error: string }).error

const REPORT = {
  target: { x: 55, y: -66 },
  scouts: { sent: 12, lost: 2 },
  troops: [
    { unit: 'Phalanx', count: 1250, lost: 5 },
    { unit: 'Hero', count: 1, lost: 0 },
  ],
  kind: 'resources',
  resources: { lumber: 1250, clay: 640, iron: 0, crop: 45000 },
  cranny: 200,
}
// What scouts who looked at the defenses report in place of resources and cranny.
const DEFENSES = {
  kind: 'defenses',
  resources: undefined,
  cranny: undefined,
  buildings: ['Rally Point level 5', 'Palisade level 12'],
}
// The scout pastes a page of their own account, which is on the map, with a report on it.
const paste = (report: Record<string, unknown> = {}) =>
  app.request('/api/ingest', {
    method: 'POST',
    headers: { cookie: sessions[scout.id]!, 'content-type': 'application/json' },
    body: JSON.stringify({
      gameworld: host,
      ownPlayer: { name: 'Sigrun', villages: [{ id: 1, name: 'Home', x: 1, y: 1 }] },
      // Scouted just now unless said otherwise, and so after whatever was asked before.
      scoutReport: { ...REPORT, at: new Date(Date.now() + 2000).toISOString(), ...report },
    }),
  })
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const pasted = async (report: Record<string, unknown> = {}) =>
  ((await (await paste(report)).json()) as Extract<IngestResult, { synced: true }>).scoutReport

beforeAll(async () => {
  for (const user of everyone) sessions[user.id] = await signIn(user)
  const [world] = await db.insert(gameworlds).values({ host, speed: 1 }).returning()
  const [group] = await db
    .insert(groups)
    .values({ gameworldId: world!.id, name: 'Shield', discordGuildId: GUILD, defChannelId: 'c', scoutChannelId: 'c' })
    .returning()
  groupId = group!.id
  const [leaderUser] = await db.select().from(users).where(eq(users.discordUserId, leader.id))
  await db.insert(memberships).values({
    groupId,
    gameworldId: world!.id,
    userId: leaderUser!.id,
    role: 'member',
    givenRole: 'def_leader',
  })
  await db.insert(mapVillages).values([
    {
      gameworldId: world!.id,
      x: 55,
      y: -66,
      name: 'Raven Rock',
      travianPlayerId: 777,
      playerName: 'Ulf',
      population: 300,
    },
    {
      gameworldId: world!.id,
      x: 1,
      y: 1,
      name: 'Home',
      travianPlayerId: 555,
      playerName: 'Sigrun',
      population: 100,
    },
  ])
})

beforeEach(async () => {
  discord.sendScoutReport.mockReset().mockResolvedValue('message-1')
  discord.sendScoutRequest.mockReset().mockResolvedValue('message-2')
  await db.delete(scoutRequests).where(eq(scoutRequests.groupId, groupId))
  await db.update(groups).set({ scoutChannelId: 'c' }).where(eq(groups.id, groupId))
})

afterAll(async () => {
  await db.delete(gameworlds).where(eq(gameworlds.host, host))
  for (const user of everyone) await db.delete(users).where(eq(users.discordUserId, user.id))
  await db.$client.end()
})

test('a member asks for a village to be scouted, and the group sees it with the village from the map', async () => {
  const res = await ask(asker, { note: '  troops and wall  ' })
  expect(res.status).toBe(201)

  expect(await open(other)).toMatchObject([
    {
      groupId,
      x: 55,
      y: -66,
      kind: 'resources',
      village: { name: 'Raven Rock', player: 'Ulf' },
      note: 'troops and wall',
      requestedBy: { name: 'asker' },
      scout: null,
    },
  ])
})

test('a village the map does not know can be asked for, and has no name', async () => {
  const wish = await asked(asker, { x: 1, y: 2 })
  expect(wish).toMatchObject({ x: 1, y: 2, village: null, note: null })
})

test('a village has one request of a kind at a time, and the second asker is pointed to the first', async () => {
  const first = await asked(asker)

  const second = await ask(other)
  expect(second.status).toBe(409)
  expect(await second.json()).toMatchObject({ requestId: first.id })
  expect(await open(asker)).toHaveLength(1)

  // Its defenses are another trip for the scouts, and so another request.
  expect((await ask(other, { kind: 'defenses' })).status).toBe(201)
  expect((await ask(asker, { kind: 'defenses' })).status).toBe(409)
  expect((await open(asker)).map((wish) => wish.kind)).toEqual(['resources', 'defenses'])
})

test("a new request is posted in the group's channel for scout reports, with what to scout and who asks", async () => {
  await db.update(groups).set({ scoutChannelId: 'scouts' }).where(eq(groups.id, groupId))

  await ask(asker, { kind: 'defenses', note: 'before tonight' })

  expect(discord.sendScoutRequest).toHaveBeenCalledExactlyOnceWith('scouts', {
    embeds: [
      expect.objectContaining({
        title: 'Scouting wanted: Raven Rock (55|-66)',
        description: 'Village of Ulf\n**To scout:** troops and defenses\n> before tonight',
        footer: { text: 'Asked by asker' },
      }),
    ],
    components: [
      {
        type: 1,
        components: [
          expect.objectContaining({
            label: 'Open in Testudo',
            url: expect.stringMatching(new RegExp(`/groups/${groupId}$`)),
          }),
        ],
      },
    ],
  })
})

test('a request for a village the map does not know is posted by its coordinates alone', async () => {
  await ask(asker, { x: 1, y: 2 })

  const [, message] = discord.sendScoutRequest.mock.calls[0]!
  expect(message.embeds[0]).toMatchObject({
    title: 'Scouting wanted: Unknown village (1|2)',
    description: '**To scout:** troops and resources',
  })
})

test('a request is made all the same while Discord cannot be reached', async () => {
  discord.sendScoutRequest.mockResolvedValueOnce(null)
  expect((await ask(asker)).status).toBe(201)

  discord.sendScoutRequest.mockRejectedValueOnce(new Error('Missing Access'))
  expect((await ask(asker, { kind: 'defenses' })).status).toBe(201)

  expect(await open(asker)).toHaveLength(2)
})

test('only a request that was made is posted', async () => {
  await ask(asker)
  await ask(other)
  await ask(asker, { x: 401 })
  await ask(outsider, { x: 3, y: 3 })

  expect(discord.sendScoutRequest).toHaveBeenCalledOnce()
})

test('a request that does not say what to scout is refused', async () => {
  expect((await ask(asker, { kind: undefined })).status).toBe(400)
  expect((await ask(asker, { kind: 'walls' })).status).toBe(400)
  expect(await open(asker)).toEqual([])
})

test('what is not a place on the map, or a note too long to read, is refused', async () => {
  expect((await ask(asker, { x: 401 })).status).toBe(400)
  expect((await ask(asker, { y: 'north' })).status).toBe(400)
  expect((await ask(asker, { note: 'x'.repeat(201) })).status).toBe(400)
  expect(await open(asker)).toEqual([])
})

test('a member says they will scout it, and the group sees who', async () => {
  const wish = await asked(asker)

  expect((await request(scout, 'POST', `/${wish.id}/scout`)).status).toBe(204)
  expect(await open(asker)).toMatchObject([{ id: wish.id, scout: { name: 'scout' } }])
})

test('one member scouts a village at a time, until they step back', async () => {
  const wish = await asked(asker)
  await request(scout, 'POST', `/${wish.id}/scout`)

  const late = await request(other, 'POST', `/${wish.id}/scout`)
  expect(late.status).toBe(409)
  expect(await errorOf(late)).toBe('scout is already scouting it.')
  expect((await request(other, 'DELETE', `/${wish.id}/scout`)).status).toBe(409)
  expect(await open(asker)).toMatchObject([{ scout: { name: 'scout' } }])

  expect((await request(scout, 'DELETE', `/${wish.id}/scout`)).status).toBe(204)
  expect(await open(asker)).toMatchObject([{ scout: null }])
  expect((await request(other, 'POST', `/${wish.id}/scout`)).status).toBe(204)
  expect(await open(asker)).toMatchObject([{ scout: { name: 'other' } }])
})

test('saying it twice changes nothing', async () => {
  const wish = await asked(asker)
  await request(scout, 'POST', `/${wish.id}/scout`)

  expect((await request(scout, 'POST', `/${wish.id}/scout`)).status).toBe(204)
  expect(await open(asker)).toMatchObject([{ scout: { name: 'scout' } }])
})

test('whoever asked can cancel the request, and the village can then be asked for again', async () => {
  const wish = await asked(asker)

  expect((await request(asker, 'POST', `/${wish.id}/cancel`)).status).toBe(204)
  expect(await open(other)).toEqual([])
  expect((await request(scout, 'POST', `/${wish.id}/scout`)).status).toBe(409)
  expect((await request(asker, 'POST', `/${wish.id}/cancel`)).status).toBe(409)
  expect((await ask(other)).status).toBe(201)
})

test('a def leader can cancel a request of somebody else, and another member cannot', async () => {
  const wish = await asked(asker)

  expect((await request(other, 'POST', `/${wish.id}/cancel`)).status).toBe(403)
  expect(await open(asker)).toHaveLength(1)
  expect((await request(leader, 'POST', `/${wish.id}/cancel`)).status).toBe(204)
  expect(await open(asker)).toEqual([])
})

test('somebody outside the group can neither see, ask, scout nor cancel', async () => {
  const wish = await asked(asker)

  expect((await request(outsider, 'GET', `?group=${groupId}`)).status).toBe(403)
  expect((await ask(outsider, { x: 3, y: 4 })).status).toBe(403)
  expect((await request(outsider, 'POST', `/${wish.id}/scout`)).status).toBe(404)
  expect((await request(outsider, 'POST', `/${wish.id}/cancel`)).status).toBe(404)
  expect(await open(asker)).toMatchObject([{ id: wish.id, scout: null }])
})

test('nobody is told anything without signing in', async () => {
  const res = await app.request(`/api/scouting?group=${groupId}`)
  expect(res.status).toBe(401)
})

test('a pasted scout report on a village somebody asked about is posted in Discord for them, and closes the request', async () => {
  await ask(asker, { note: 'before tonight' })
  const at = new Date(Date.now() + 2000)
  const stamp = Math.floor(at.getTime() / 1000)

  expect(await pasted({ at: at.toISOString() })).toBe('posted')

  expect(discord.sendScoutReport).toHaveBeenCalledExactlyOnceWith(
    'c',
    {
      embeds: [
        expect.objectContaining({
          title: 'Scouted: Raven Rock (55|-66)',
          description: [
            'Village of Ulf',
            `Scouted <t:${stamp}:R>, at <t:${stamp}:T> on <t:${stamp}:D>`,
            '**Troops:** 1,250 Phalanx (5 lost), 1 Hero',
            '**Resources:** 1,250 lumber, 640 clay, 0 iron, 45,000 crop',
            '**Cranny:** hides 200 of each',
            '**Scouts:** 12 sent, 2 lost',
            '> before tonight',
          ].join('\n'),
          footer: { text: 'Scouted by scout' },
        }),
      ],
    },
    // Whoever asked is the one to mention, and not whoever said they would scout it.
    asker.id,
  )
  expect(await open(asker)).toEqual([])
})

test('an empty village is said to have no troops', async () => {
  await ask(asker)
  await pasted({ troops: [] })
  const [, message] = discord.sendScoutReport.mock.calls[0]!
  expect(message.embeds[0].description).toContain('**Troops:** none')
})

test('the report goes to the channel the group has for scout reports, not the one for def calls', async () => {
  await db.update(groups).set({ scoutChannelId: 'scouts' }).where(eq(groups.id, groupId))
  await ask(asker)

  await pasted()
  expect(discord.sendScoutReport.mock.calls[0]![0]).toBe('scouts')
})

test('a report on a village nobody asked about is posted nowhere', async () => {
  await ask(asker)

  expect(await pasted({ target: { x: 9, y: 9 } })).toBe('not_asked')
  expect(discord.sendScoutReport).not.toHaveBeenCalled()
  expect(await open(asker)).toHaveLength(1)
})

test('a report of resources does not answer a request for defenses, nor the other way around', async () => {
  await ask(asker, { kind: 'defenses' })

  expect(await pasted()).toBe('other_kind')
  expect(discord.sendScoutReport).not.toHaveBeenCalled()

  await ask(other)
  expect(await pasted()).toBe('posted')
  expect((await open(asker)).map((wish) => wish.kind)).toEqual(['defenses'])

  await request(asker, 'POST', `/${(await open(asker))[0]!.id}/cancel`)
  await ask(other)
  expect(await pasted(DEFENSES)).toBe('other_kind')
  expect(discord.sendScoutReport).toHaveBeenCalledOnce()
})

test('a pasted report of defenses answers a request for defenses, with the buildings the scouts saw', async () => {
  await ask(asker, { kind: 'defenses' })
  const at = new Date(Date.now() + 2000)
  const stamp = Math.floor(at.getTime() / 1000)

  expect(await pasted({ ...DEFENSES, at: at.toISOString() })).toBe('posted')

  expect(discord.sendScoutReport.mock.calls[0]![1].embeds[0].description).toBe(
    [
      'Village of Ulf',
      `Scouted <t:${stamp}:R>, at <t:${stamp}:T> on <t:${stamp}:D>`,
      '**Troops:** 1,250 Phalanx (5 lost), 1 Hero',
      '**Defenses:** Rally Point level 5, Palisade level 12',
      '**Scouts:** 12 sent, 2 lost',
    ].join('\n'),
  )
  expect(await open(asker)).toEqual([])
})

test('a report from before the scouting was asked for does not answer it', async () => {
  const before = ago(1)
  await ask(asker)

  expect(await pasted({ at: before })).toBe('too_old')
  expect(await pasted({ at: ago(60 * 24 * 30) })).toBe('too_old')
  expect(discord.sendScoutReport).not.toHaveBeenCalled()
  expect(await open(asker)).toHaveLength(1)

  // Where nobody has asked, there is nothing for a report to be too old for.
  expect(await pasted({ at: before, target: { x: 9, y: 9 } })).toBe('not_asked')
  expect(await pasted()).toBe('posted')
})

test('a report pasted a second time is not posted again', async () => {
  await ask(asker)
  await pasted()

  expect(await pasted()).toBe('not_asked')
  expect(discord.sendScoutReport).toHaveBeenCalledOnce()
})

test('while Discord cannot be reached the request stays open, and the report can be pasted again', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  await ask(asker)

  // No bot is running.
  discord.sendScoutReport.mockResolvedValueOnce(null)
  expect(await pasted()).toBe('not_posted')
  discord.sendScoutReport.mockRejectedValueOnce(new Error('Missing Access'))
  expect(await pasted()).toBe('not_posted')
  expect(await open(asker)).toHaveLength(1)

  expect(await pasted()).toBe('posted')
  expect(await open(asker)).toEqual([])
  logged.mockRestore()
})

test('a page without a scout report says nothing about one', async () => {
  await ask(asker)
  const res = await app.request('/api/ingest', {
    method: 'POST',
    headers: { cookie: sessions[scout.id]!, 'content-type': 'application/json' },
    body: JSON.stringify({
      gameworld: host,
      ownPlayer: { name: 'Sigrun', villages: [{ id: 1, name: 'Home', x: 1, y: 1 }] },
    }),
  })
  expect(await res.json()).toEqual({ synced: true, group: 'Shield', account: 'Sigrun' })
  expect(discord.sendScoutReport).not.toHaveBeenCalled()
})

test('a scout report that cannot be right is refused, and its parser named', async () => {
  await ask(asker)
  for (const wrong of [
    { target: { x: 55 } },
    { target: { x: 401, y: 0 } },
    { at: '' },
    { at: '03.02.26, 14:05:09' },
    { at: '2026-02-31T25:00:00.000Z' },
    // Scouts do not report from the future.
    { at: new Date(Date.now() + 3600_000).toISOString() },
    { scouts: { sent: 0, lost: 0 } },
    { scouts: { sent: 2, lost: 3 } },
    { troops: [{ unit: '', count: 1, lost: 0 }] },
    { troops: [{ unit: 'Phalanx', count: 0, lost: 0 }] },
    { troops: 'many' },
    { resources: { lumber: 1, clay: 2, iron: 3 } },
    { resources: { lumber: 1, clay: 2, iron: 3, crop: -4 } },
    { cranny: 1.5 },
    { kind: undefined },
    { kind: 'walls' },
    { ...DEFENSES, buildings: [] },
    { ...DEFENSES, buildings: ['Rally Point level 5', ''] },
    { ...DEFENSES, buildings: 'a wall' },
  ]) {
    const res = await paste(wrong)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'malformed capture', parser: 'scoutReport' })
  }
  expect(discord.sendScoutReport).not.toHaveBeenCalled()
  expect(await open(asker)).toHaveLength(1)
})
