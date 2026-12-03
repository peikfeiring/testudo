import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import {
  createSignedInUser,
  extensionId,
  launchWithExtension,
  testudoExtension,
  WEB_URL,
} from './harness.ts'

// The hard constraint in plan.md: the extension only reads pages the player has
// opened. It never sends a request to a Travian server.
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
  villageList: [{ id: 1, name: 'Sample Village', x: 0, y: 0 }],
}
const GAME_PAGE = `<!doctype html><link rel="icon" href="data:,"><title>Travian</title>
<p>Game page</p>
<script>var boot = { viewData: ${JSON.stringify({ ownPlayer: OWN_PLAYER })} }</script>`
const QUIET_MS = 2000

const rogueExtension = fileURLToPath(new URL('../fixtures/rogue-extension', import.meta.url))

let proxy: Server
let proxyUrl: string
let travianRequests: string[]

const isTravian = (host: string) => /(^|\.)travian\.com$/.test(host)

test.beforeAll(async () => {
  proxy = createServer((req, res) => {
    if (isTravian(new URL(req.url!).hostname)) travianRequests.push(req.url!)
    res.writeHead(200, { 'content-type': 'text/html' }).end(GAME_PAGE)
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
    }

    const popup = await context.newPage()
    await popup.goto(`chrome-extension://${extensionId(testudoExtension)}/popup.html`)
    await expect(popup.getByText('Last game page: Sample Player on ts8.x1.europe.travian.com')).toBeVisible()

    await page.waitForTimeout(QUIET_MS)
    expect(travianRequests).toEqual(playerNavigations)
  } finally {
    await context.close()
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
    expect(manifest.background).toBeUndefined()
  })
}
