import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import {
  createSignedInUser,
  extensionId,
  launchWithExtension,
  sendPage,
  testudoExtension,
  WEB_URL,
} from './harness.ts'

// The hard constraints in plan.md: the extension reads a game page only when the
// player presses Send, and it never sends a request to a Travian server.
//
// The browser's whole network goes through a recording proxy that also plays the
// part of the game, so the only Travian requests that may appear are the pages
// this test navigates to itself, standing in for the player.

const GAMEWORLD = 'http://ts8.x1.europe.travian.com'
const OWN_PLAYER = {
  name: 'Sample Player',
  tribeId: 1,
  isSitter: false,
  village: { id: 1 },
  villageList: [{ id: 1, name: 'Sample Village', x: 0, y: 0, incomingAttacksAmount: 2 }],
}
const gamePage = (ownPlayer: object) => `<!doctype html><link rel="icon" href="data:,"><title>Travian</title>
<p>Game page</p>
<script>var boot = { viewData: ${JSON.stringify({ ownPlayer })} }</script>`
// What a game update could do to a page: drop something the parser reads, or
// change the shape of it so that what is read is no longer a village.
// The field of the map at these coordinates, as the game's links name it.
const field = (x: number, y: number) => (200 - y) * 401 + (x + 200) + 1
// The rally point of Sample Village, with 120 of the tribe's first unit and 10 of
// its fourth on their way to reinforce the village at (3|4).
const RALLY_POINT = `${gamePage(OWN_PLAYER)}
<table class="troop_details outSupply">
  <thead><tr>
    <td class="role"><a href="/map?d=${field(0, 0)}">Sample Village</a></td>
    <td class="troopHeadline"><a href="/map?d=${field(3, 4)}">Reinforcement for Other Village</a></td>
  </tr></thead>
  <tbody class="units"><tr>
    <th class="coords"><span class="coordinateX">(0</span>|<span class="coordinateY">0)</span></th>
    ${[1, 2, 3, 4].map((unit) => `<td class="uniticon"><img class="unit u${unit}"></td>`).join('')}
  </tr></tbody>
  <tbody class="units last"><tr>
    <th>Troops</th><td class="unit">120</td><td class="unit none">0</td><td class="unit none">0</td><td class="unit">10</td>
  </tr></tbody>
  <tbody class="infos"><tr><th>Arrival</th><td>
    <div class="in">in <span class="timer" counting="down" value="1800">0:30:00</span> hrs.</div>
    <div class="at"><span>at 12:07:30</span></div>
  </td></tr></tbody>
</table>`
const PAGES: Record<string, string> = {
  '/without-villages.php': gamePage({ ...OWN_PLAYER, villageList: undefined }),
  '/without-coordinates.php': gamePage({ ...OWN_PLAYER, villageList: [{ id: 1, name: 'Sample Village' }] }),
  '/rally-point.php': RALLY_POINT,
}
const QUIET_MS = 2000

const rogueExtension = fileURLToPath(new URL('../fixtures/rogue-extension', import.meta.url))

let proxy: Server
let proxyUrl: string
let travianRequests: string[]

const isTravian = (host: string) => /(^|\.)travian\.com$/.test(host)

test.beforeAll(async () => {
  proxy = createServer((req, res) => {
    if (isTravian(new URL(req.url!).hostname)) travianRequests.push(req.url!)
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(PAGES[new URL(req.url!).pathname] ?? gamePage(OWN_PLAYER))
  })
  proxy.on('connect', (req, socket) => {
    const host = req.url!.replace(/:\d+$/, '')
    if (isTravian(host)) travianRequests.push(`https://${req.url}`)
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
  })
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  proxyUrl = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`
})

test.beforeEach(() => {
  travianRequests = []
})

test.afterAll(() => proxy.close())

test('the extension sends no request to a Travian host', async () => {
  const user = await createSignedInUser()
  const context = await launchWithExtension(testudoExtension, proxyUrl)
  try {
    await user.signIn(context)
    // A group on some other gameworld: enough to pair the extension, which then
    // has captures to send, while the gameworld being played stays unsynced.
    await user.joinGroup(context)
    const page = await context.newPage()
    await page.goto(WEB_URL)
    await expect(page.getByText('Extension: connected')).toBeVisible()

    const playerNavigations = [
      `${GAMEWORLD}/dorf1.php`,
      `${GAMEWORLD}/build.php?id=39&gid=16&tt=1`,
      `${GAMEWORLD}/dorf3.php`,
    ]
    for (const url of playerNavigations) {
      await page.goto(url)
      await expect(page.getByText('Game page')).toBeVisible()
      expect(await sendPage(context, page)).toContain(
        'Sample Player on ts8.x1.europe.travian.com is not synced',
      )
    }

    await page.waitForTimeout(QUIET_MS)
    expect(travianRequests).toEqual(playerNavigations)
  } finally {
    await context.close()
    await user.remove()
  }
})

test('a game page is read when the member presses Send and not before, and the dashboard says how fresh it is', async () => {
  const user = await createSignedInUser()
  const context = await launchWithExtension(testudoExtension, proxyUrl)
  try {
    const { host, worldId, groupId } = await user.joinGroup(context)
    await user.db.query(
      `insert into map_villages (gameworld_id, x, y, name, travian_player_id, player_name, population)
       values ($1, 0, 0, 'Sample Village', 7, $2, 50)`,
      [worldId, OWN_PLAYER.name],
    )
    await user.signIn(context)
    const page = await context.newPage()
    await page.goto(WEB_URL)
    await expect(page.getByText('Extension: connected')).toBeVisible()
    await page.goto(`http://${host}/dorf1.php`)
    await expect(page.getByText('Game page')).toBeVisible()

    // Travian forbids collecting from the game automatically: an open game page
    // alone sends nothing.
    await page.waitForTimeout(QUIET_MS)
    const unsent = await user.db.query('select 1 from accounts where group_id = $1', [groupId])
    expect(unsent.rows).toEqual([])
    const idle = await context.newPage()
    await idle.goto(`chrome-extension://${extensionId(testudoExtension)}/popup.html`)
    await expect(idle.getByText('Nothing sent yet')).toBeVisible()
    await idle.close()

    const said = await sendPage(context, page)
    expect(said).toContain('Sent\n')
    expect(said).toContain(`Last sync: Sample Player on ${host} to Sample Group`)

    const stored = await user.db.query(
      `select v.name, v.x, v.y, v.incoming_attacks from villages v join accounts a on a.id = v.account_id
       where a.group_id = $1 and a.travian_player_id = 7`,
      [groupId],
    )
    expect(stored.rows).toEqual([{ name: 'Sample Village', x: 0, y: 0, incoming_attacks: 2 }])

    await page.goto(WEB_URL)
    await expect(page.getByText('You are all set')).toBeVisible()
    await expect(page.getByText('Villages: read under a minute ago')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Villages under attack' })).toBeVisible()
    await expect(page.getByText('2 attacks')).toBeVisible()

    // Half an hour past 25: the age is worked out against the browser's clock, which
    // need not agree with the database's to the second.
    await user.db.query(
      "update accounts set villages_captured_at = now() - interval '25 hours 30 minutes' where group_id = $1",
      [groupId],
    )
    await page.reload()
    await expect(page.getByText('1 of 2 in place')).toBeVisible()
    await expect(page.getByText('Villages: 25 h old')).toBeVisible()
    await expect(
      page.getByText('The village list of Sample Player was last read 25 h ago.'),
    ).toBeVisible()
    expect(travianRequests).toEqual([`http://${host}/dorf1.php`])
  } finally {
    await context.close()
    await user.remove()
  }
})

test('troops the member sent to a village with a call show on the call as verified', async () => {
  const user = await createSignedInUser()
  const context = await launchWithExtension(testudoExtension, proxyUrl)
  try {
    const { host, worldId, groupId } = await user.joinGroup(context)
    await user.db.query(
      `insert into map_villages (gameworld_id, x, y, name, travian_player_id, player_name, population)
       values ($1, 0, 0, 'Sample Village', 7, $2, 50), ($1, 3, 4, 'Other Village', 8, 'Another Player', 80)`,
      [worldId, OWN_PLAYER.name],
    )
    const call = await user.db.query(
      `insert into def_calls (group_id, target_x, target_y, landing_at, upkeep_needed, status)
       values ($1, 3, 4, now() + interval '1 hour', 1000, 'open') returning id`,
      [groupId],
    )
    await user.signIn(context)
    const page = await context.newPage()
    await page.goto(WEB_URL)
    await expect(page.getByText('Extension: connected')).toBeVisible()
    await page.goto(`http://${host}/rally-point.php`)
    await expect(page.getByText('Game page')).toBeVisible()
    expect(await sendPage(context, page)).toContain('Sent\n')

    // 120 units that eat one crop each and 10 that eat two.
    await page.goto(`${WEB_URL}/calls/${call.rows[0].id}`)
    await expect(page.getByText('140 of 1,000 sent')).toBeVisible()
    await expect(page.getByText('Verified', { exact: true })).toBeVisible()

    // The member sends the rally point again: the same troops are not counted twice.
    await page.goto(`http://${host}/rally-point.php`)
    await expect(page.getByText('Game page')).toBeVisible()
    expect(await sendPage(context, page)).toContain('Sent\n')
    const stored = await user.db.query(
      'select upkeep, verified, def_call_id from reinforcements where group_id = $1',
      [groupId],
    )
    expect(stored.rows).toEqual([{ upkeep: 140, verified: true, def_call_id: call.rows[0].id }])
    expect(travianRequests).toEqual([`http://${host}/rally-point.php`, `http://${host}/rally-point.php`])
  } finally {
    await context.close()
    await user.remove()
  }
})

test('a game page the parser cannot read is reported to the backend, and nothing of it shows in the game', async () => {
  const user = await createSignedInUser()
  const context = await launchWithExtension(testudoExtension, proxyUrl)
  let gameworld: string | undefined
  try {
    const { host } = await user.joinGroup(context)
    gameworld = host
    await user.signIn(context)
    const page = await context.newPage()
    await page.goto(WEB_URL)
    await expect(page.getByText('Extension: connected')).toBeVisible()

    const complaints: string[] = []
    page.on('pageerror', (error) => complaints.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') complaints.push(message.text())
    })
    const playerNavigations = [
      `http://${host}/without-villages.php`,
      `http://${host}/without-coordinates.php`,
    ]
    for (const url of playerNavigations) {
      await page.goto(url)
      await expect(page.getByText('Game page')).toBeVisible()
      expect(await sendPage(context, page)).toContain(
        'Testudo could not read this page. The problem was reported.',
      )
    }

    const { version } = JSON.parse(readFileSync(`${testudoExtension}/manifest.json`, 'utf8'))
    await expect
      .poll(async () => {
        const { rows } = await user.db.query(
          'select parser, page, error, version, count from parser_failures where gameworld = $1 order by page',
          [host],
        )
        return rows
      })
      .toEqual([
        { parser: 'ownPlayer', page: '/without-coordinates.php', error: 'malformed capture', version, count: 1 },
        { parser: 'ownPlayer', page: '/without-villages.php', error: 'TypeError', version, count: 1 },
      ])
    expect(complaints).toEqual([])
    expect(travianRequests).toEqual(playerNavigations)
  } finally {
    await context.close()
    if (gameworld) await user.db.query('delete from parser_failures where gameworld = $1', [gameworld])
    await user.remove()
  }
})

test('the check catches an extension that does contact Travian', async () => {
  const context = await launchWithExtension(rogueExtension, proxyUrl)
  try {
    const page = await context.newPage()
    await page.goto(`${GAMEWORLD}/dorf1.php`)
    await expect
      .poll(() => travianRequests)
      .toEqual(
        expect.arrayContaining([
          `${GAMEWORLD}/from-background`,
          `${GAMEWORLD}/from-content-script`,
        ]),
      )
  } finally {
    await context.close()
  }
})

for (const build of ['chrome-mv3', 'firefox-mv2']) {
  test(`the ${build} manifest asks for no access to Travian beyond reading pages`, () => {
    const manifest = JSON.parse(
      readFileSync(new URL(`../../apps/extension/.output/${build}/manifest.json`, import.meta.url), 'utf8'),
    )
    const granted = [...(manifest.permissions ?? []), ...(manifest.host_permissions ?? [])]
    expect(granted.filter((permission: string) => permission.includes('travian'))).toEqual([])
  })
}
