import { expect, test } from '@playwright/test'
import { copyAndPaste, createSignedInUser, WEB_URL } from './harness.ts'

// Travian allows no tool to read the game. What it allows is that the player
// copies a page and pastes it into a tool, so that is how game data gets here.

// The field of the map at these coordinates, as the game's links name it.
const field = (x: number, y: number) => (200 - y) * 401 + (x + 200) + 1

const village = (id: number, name: string, x: number | string, y: number | string, marks = '') => `
<div class="listEntry village ${marks}" data-did="${id}">
  <a href="#"><span class="name">${name}</span></a>
  <span class="coordinatesGrid"><span class="coordinateX">(${x}</span>|<span class="coordinateY">${y})</span></span>
</div>`
// A game page as the game lays it out: the account and its villages in the sidebar,
// and whatever the page itself is about in its content.
const gamePage = (
  villages: string,
  content = '',
  kind = 'build buildRallyPoint',
) => `<!doctype html><title>Travian</title>
<div id="content" class="${kind}"><h1>Rally Point</h1>${content}</div>
<div id="sidebarBoxActiveVillage"><div class="playerName">Sample Player</div></div>
<div id="sidebarBoxVillageList"><div class="villageList">${villages}</div></div>`
// 120 of the tribe's first unit and 10 of its fourth, half an hour from the village
// at (3|4), sent from the given village.
const reinforcement = (fromX: number, fromY: number) => `
<table class="troop_details outSupply">
  <thead><tr>
    <td class="role"><a href="/map?d=${field(fromX, fromY)}">Sample Village</a></td>
    <td class="troopHeadline"><a href="/map?d=${field(3, 4)}">Reinforcement for Other Village</a></td>
  </tr></thead>
  <tbody class="units"><tr>
    <th class="coords"><span class="coordinateX">(${fromX}</span>|<span class="coordinateY">${fromY})</span></th>
    ${[1, 2, 3, 4].map((unit) => `<td class="uniticon"><img class="unit u${unit}" alt=""></td>`).join('')}
  </tr></tbody>
  <tbody class="units last"><tr>
    <th>Troops</th><td class="unit">120</td><td class="unit none">0</td><td class="unit none">0</td><td class="unit">10</td>
  </tr></tbody>
  <tbody class="infos"><tr><th>Arrival</th><td>
    <div class="in">in <span class="timer" counting="down" value="1800">0:30:00</span> hrs.</div>
    <div class="at"><span>at 12:07:30</span></div>
  </td></tr></tbody>
</table>`
const OWN_VILLAGE = village(1, 'Sample Village', 0, 0)
// An attack from the village at (9|9) on the given village, half an hour away. The
// game does not say which troops are coming.
const attack = (onX: number, onY: number) => `
<table class="troop_details inAttack">
  <thead><tr>
    <td class="role"><a href="/map?d=${field(9, 9)}">Raider Village</a></td>
    <td class="troopHeadline"><a class="markAttack"><img class="markAttack markAttack0" alt=""></a><a href="/map?d=${field(onX, onY)}">Attack on a village</a></td>
  </tr></thead>
  <tbody class="units"><tr>
    <th class="coords"><span class="coordinateX">(9</span>|<span class="coordinateY">9)</span></th>
    <td class="uniticon"><img class="unit u11" alt=""></td>
  </tr></tbody>
  <tbody class="units last"><tr><th>Troops</th><td class="unit">?</td></tr></tbody>
  <tbody class="infos"><tr><th>Arrival</th><td>
    <div class="in">in <span class="timer" counting="down" value="1800">0:30:00</span> hrs.</div>
    <div class="at"><span>at 12:07:30</span></div>
  </td></tr></tbody>
</table>`

const troopRows = (counts: number[], dead: number[]) => `
<table>
  <tbody class="units"><tr><th class="coords"></th>
    ${counts.map((_, unit) => `<td class="uniticon"><img class="unit u${unit + 1}" alt="Unit ${unit + 1}"></td>`).join('')}
  </tr></tbody>
  <tbody class="units"><tr><th><i class="troopCount_small"></i></th>
    ${counts.map((count) => `<td class="unit">${count}</td>`).join('')}
  </tr></tbody>
  <tbody class="units"><tr><th><i class="troopDead_small"></i></th>
    ${dead.map((count) => `<td class="unit">${count}</td>`).join('')}
  </tr></tbody>
</table>`
const found = (icon: string, value: number) =>
  `<div class="inlineIcon resources"><i class="${icon}"></i><span class="value">${value}</span></div>`
// A date as a report writes it, in the time zone of the browser, which under these
// tests is the time zone they run in themselves.
const two = (part: number) => String(part).padStart(2, '0')
const reportDate = (at: Date) =>
  `${two(at.getDate())}.${two(at.getMonth() + 1)}.${two(at.getFullYear() % 100)}, ` +
  `${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`
const RESOURCES = `
        <div>${found('lumber', 100)}${found('clay', 200)}${found('iron', 300)}${found('crop', 400)}</div>
        <div>${found('building_small tribe3 type23', 150)}${found('carry half', 400)}</div>`
const DEFENSES = `
        <div><div class="inlineIcon resources"><i class="building_small tribe3 type16"></i><span class="value">Rally Point level <b>5</b></span></div></div>`
// The report of two scouts sent from Sample Village, who found forty of a unit in
// the village at the given coordinates, at the given time, and its resources unless
// they looked at something else.
const scoutReport = (x: number, y: number, at: Date, seen = RESOURCES) => `
<div id="reportWrapper">
  <div class="header"><div class="time"><div class="text">${reportDate(at)}</div></div></div>
  <div class="body">
    <div class="role attacker">
      <div class="troopHeadline"><a class="village" href="/map?d=${field(0, 0)}">Sample Village</a></div>
      ${troopRows([0, 2], [0, 0])}
      <table class="additionalInformation"><tbody class="infos"><tr><th>Information</th><td>${seen}
      </td></tr></tbody></table>
    </div>
    <div class="role defender">
      <div class="troopHeadline"><a class="village" href="/map?d=${field(x, y)}">Other Village</a></div>
      ${troopRows([40, 0], [0, 0])}
    </div>
  </div>
</div>`

test('a member pastes their rally point: their villages are read and their troops count on the call', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const { worldId, groupId } = await user.joinGroup(context)
    await user.db.query(
      `insert into map_villages (gameworld_id, x, y, name, travian_player_id, player_name, population)
       values ($1, 0, 0, 'Sample Village', 7, 'Sample Player', 50), ($1, 3, 4, 'Other Village', 8, 'Another Player', 80)`,
      [worldId],
    )
    const call = await user.db.query(
      `insert into def_calls (group_id, target_x, target_y, landing_at, upkeep_needed, status)
       values ($1, 3, 4, now() + interval '1 hour', 1000, 'open') returning id`,
      [groupId],
    )
    await user.signIn(context)
    // Testudo itself has nothing to ask of Travian either.
    const travianRequests: string[] = []
    context.on('request', (request) => {
      if (/(^|\.)travian\.com$/.test(new URL(request.url()).hostname)) travianRequests.push(request.url())
    })

    await page.goto(WEB_URL)
    await expect(page.getByText('Villages: not read yet')).toBeVisible()
    await expect(
      page.getByText('Your village list has not been read yet. Copy a page in the game and paste it here.'),
    ).toBeVisible()

    const rallyPoint = gamePage(OWN_VILLAGE, reinforcement(0, 0))
    await copyAndPaste(context, page, rallyPoint)
    await expect(page.getByRole('status')).toHaveText(
      'Read Sample Player: 1 village and 1 reinforcement on the way.',
    )
    await expect(page.getByText('You are all set')).toBeVisible()
    await expect(page.getByText('Villages: read under a minute ago')).toBeVisible()
    await expect(page.getByLabel('Paste a game page')).toHaveValue('')

    // 120 units that eat one crop each and 10 that eat two.
    const row = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Active def calls' }) })
      .getByRole('link', { name: /Other Village \(3\|4\)/ })
    await expect(row).toContainText('140 of 1,000 sent')
    await row.click()
    await expect(page.getByText('Verified', { exact: true })).toBeVisible()

    // The member pastes the rally point again, this time without looking for the box:
    // it is read all the same, and the same troops are not counted twice.
    await page.getByRole('link', { name: 'Dashboard' }).click()
    await expect(page.getByRole('status')).toHaveText('')
    await copyAndPaste(context, page, rallyPoint, { intoBox: false })
    await expect(page.getByRole('status')).toHaveText(
      'Read Sample Player: 1 village and 1 reinforcement on the way.',
    )
    const stored = await user.db.query(
      'select upkeep, verified, def_call_id from reinforcements where group_id = $1',
      [groupId],
    )
    expect(stored.rows).toEqual([{ upkeep: 140, verified: true, def_call_id: call.rows[0].id }])

    // Half an hour past 25: the age is worked out against the browser's clock, which
    // need not agree with the database's to the second.
    await user.db.query(
      "update accounts set villages_captured_at = now() - interval '25 hours 30 minutes' where group_id = $1",
      [groupId],
    )
    await page.reload()
    await expect(page.getByText('0 of 1 in place')).toBeVisible()
    await expect(page.getByText('Villages: 25 h old')).toBeVisible()
    await expect(
      page.getByText('The village list of Sample Player was last read 25 h ago.'),
    ).toBeVisible()
    expect(travianRequests).toEqual([])
  } finally {
    await user.remove()
  }
})

test('a member pastes their rally point under attack: nobody is told until they say how much defense is needed', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const { worldId, groupId } = await user.joinGroup(context)
    await user.db.query(
      `insert into map_villages (gameworld_id, x, y, name, travian_player_id, player_name, population)
       values ($1, 0, 0, 'Sample Village', 7, 'Sample Player', 50), ($1, 5, 5, 'Second Village', 7, 'Sample Player', 50),
              ($1, 9, 9, 'Raider Village', 9, 'Raider', 300)`,
      [worldId],
    )
    await user.signIn(context)
    await page.goto(WEB_URL)
    const calls = () =>
      user.db
        .query('select status, upkeep_needed, discord_message_id from def_calls where group_id = $1 order by id', [groupId])
        .then((result) => result.rows)
    const pasteCard = page.locator('.card').filter({ has: page.getByLabel('Paste a game page') })
    const activeCalls = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Active def calls' }) })
      .getByRole('listitem')

    const rallyPoint = gamePage(
      village(1, 'Sample Village', 0, 0, 'attack') + village(2, 'Second Village', 5, 5),
      attack(0, 0),
    )
    await copyAndPaste(context, page, rallyPoint)
    await expect(page.getByRole('status')).toHaveText(
      'Read Sample Player: 2 villages. 1 attack on the village is on the way. Nobody has called for defense yet.',
    )
    await expect(activeCalls).toHaveCount(1)
    await expect(activeCalls).toContainText('Sample Village (0|0)')
    await expect(activeCalls).toContainText('1 attack seen')
    await expect(activeCalls).toContainText('Not called yet')
    expect(await calls()).toEqual([{ status: 'draft', upkeep_needed: null, discord_message_id: null }])

    // The same rally point again is the same attack.
    await copyAndPaste(context, page, rallyPoint)
    await expect(page.getByRole('status')).toContainText('Nobody has called for defense yet.')
    expect(await calls()).toHaveLength(1)

    await pasteCard.getByRole('link', { name: 'Call for defense' }).click()
    await expect(page.getByRole('heading', { name: 'Sample Village' })).toBeVisible()
    await expect(page.getByText('Nobody has called for defense here yet.')).toBeVisible()
    await expect(page.getByText('Raider Village (9|9)')).toBeVisible()
    await expect(page.getByText(/Raider, lands at/)).toBeVisible()
    await page.getByLabel('Defense needed').fill('3000')
    await page.getByLabel('Note').fill('Rams likely')
    await page.getByRole('button', { name: 'Call for defense' }).click()
    await expect(page.getByText('0 of 3,000 sent')).toBeVisible()
    await expect(page.getByText(`Called by ${user.username}`)).toBeVisible()
    await expect(page.getByText('Rams likely')).toBeVisible()
    await expect(page.getByText('Raider Village (9|9)')).toBeVisible()
    expect(await calls()).toMatchObject([{ status: 'open', upkeep_needed: 3000 }])

    // The attacks on another village are fakes: its draft is dismissed and stays so.
    await page.getByRole('link', { name: 'Dashboard' }).click()
    const fakes = gamePage(
      village(1, 'Sample Village', 0, 0, 'attack') + village(2, 'Second Village', 5, 5, 'attack'),
      attack(5, 5),
    )
    await copyAndPaste(context, page, fakes)
    await expect(page.getByRole('status')).toContainText('Nobody has called for defense yet.')
    await page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Villages under attack' }) })
      .getByRole('listitem')
      .filter({ hasText: 'Second Village (5|5)' })
      .getByRole('link', { name: 'Call for defense' })
      .click()
    await expect(page.getByRole('heading', { name: 'Second Village' })).toBeVisible()
    page.on('dialog', (dialog) => void dialog.accept())
    await page.getByRole('button', { name: 'Dismiss' }).click()
    await expect(page.getByText('Cancelled')).toBeVisible()
    await expect(page.getByLabel('Defense needed')).toBeHidden()

    await page.getByRole('link', { name: 'Dashboard' }).click()
    await copyAndPaste(context, page, fakes)
    await expect(page.getByRole('status')).toHaveText(
      'Read Sample Player: 2 villages. 1 attack on the village is on the way.',
    )
    await expect(pasteCard.getByRole('link', { name: 'Call for defense' })).toBeHidden()
    await expect(activeCalls).toHaveCount(1)
    expect((await calls()).map((call) => call.status)).toEqual(['open', 'cancelled'])
  } finally {
    await user.remove()
  }
})

test('what is pasted is refused when it is not a game page, or a page of another gameworld', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const { worldId, groupId } = await user.joinGroup(context)
    await user.db.query(
      `insert into map_villages (gameworld_id, x, y, name, travian_player_id, player_name, population)
       values ($1, 0, 0, 'Sample Village', 7, 'Sample Player', 50)`,
      [worldId],
    )
    await user.signIn(context)
    await page.goto(WEB_URL)

    await copyAndPaste(context, page, '<p>Notes for the alliance meeting</p>')
    await expect(page.getByRole('status')).toContainText('That is not a page of the game.')

    // A player of the same name, but none of the villages is theirs on this map.
    await copyAndPaste(context, page, gamePage(village(9, 'Elsewhere', 40, 40)))
    await expect(page.getByRole('status')).toContainText(
      'Testudo does not find Sample Player with these villages on the map',
    )
    const stored = await user.db.query('select 1 from accounts where group_id = $1', [groupId])
    expect(stored.rows).toEqual([])
  } finally {
    await user.remove()
  }
})

test('a pasted page the parsers cannot read is reported to the owner, by its kind and nothing more', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  let gameworld: string | undefined
  try {
    const { host, worldId } = await user.joinGroup(context)
    gameworld = host
    await user.db.query(
      `insert into map_villages (gameworld_id, x, y, name, travian_player_id, player_name, population)
       values ($1, 0, 0, 'Sample Village', 7, 'Sample Player', 50)`,
      [worldId],
    )
    await user.signIn(context)
    await page.goto(WEB_URL)
    const failures = async () =>
      (
        await user.db.query(
          'select parser, page, error, count from parser_failures where gameworld = $1 order by parser, error',
          [host],
        )
      ).rows

    // What a game update could do to a page: a village without its coordinates.
    await copyAndPaste(context, page, gamePage(village(1, 'Sample Village', '', '')))
    await expect(page.getByRole('status')).toHaveText(
      'Testudo could not read this page. The problem was reported.',
    )
    // Troops that do not leave from one of the account's villages were misread.
    await copyAndPaste(context, page, gamePage(OWN_VILLAGE, reinforcement(9, 9)))
    await expect(page.getByRole('status')).toHaveText(
      'Testudo could not read this page. The problem was reported.',
    )
    // The troops unreadable, the villages fine: the villages are still taken.
    await copyAndPaste(
      context,
      page,
      gamePage(OWN_VILLAGE, reinforcement(0, 0).replace('at 12:07:30', 'soon')),
    )
    await expect(page.getByRole('status')).toHaveText(
      'Read Sample Player: 1 village. The troops on the page could not be read, and the problem was reported.',
    )

    expect(await failures()).toEqual([
      { parser: 'outgoingReinforcements', page: '/build.buildRallyPoint', error: 'Error', count: 1 },
      { parser: 'outgoingReinforcements', page: '/build.buildRallyPoint', error: 'malformed capture', count: 1 },
      { parser: 'ownPlayer', page: '/build.buildRallyPoint', error: 'Error', count: 1 },
    ])
  } finally {
    if (gameworld) await user.db.query('delete from parser_failures where gameworld = $1', [gameworld])
    await user.remove()
  }
})

test('a member pastes a scout report: it answers the scouting request for the village it is about', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  let gameworld: string | undefined
  try {
    const { host, worldId, groupId } = await user.joinGroup(context)
    gameworld = host
    await user.db.query(
      `insert into map_villages (gameworld_id, x, y, name, travian_player_id, player_name, population)
       values ($1, 0, 0, 'Sample Village', 7, 'Sample Player', 50), ($1, 3, 4, 'Other Village', 8, 'Another Player', 80)`,
      [worldId],
    )
    await user.db.query(
      `insert into scout_requests (group_id, target_x, target_y, kind, requested_by_user_id)
       values ($1, 3, 4, 'resources', $2), ($1, 5, 6, 'defenses', $2)`,
      [groupId, user.id],
    )
    await user.signIn(context)
    await page.goto(WEB_URL)
    await expect(page.getByRole('listitem').filter({ hasText: 'Other Village (3|4)' })).toBeVisible()

    const now = new Date(Date.now() + 5000)
    const yesterday = new Date(Date.now() - 24 * 3600_000)
    await copyAndPaste(context, page, gamePage(OWN_VILLAGE, scoutReport(40, 40, now), 'reports'))
    await expect(page.getByRole('status')).toHaveText(
      'Read Sample Player: 1 village. Nobody has asked for that village to be scouted, so the scout report was not sent on.',
    )

    await copyAndPaste(context, page, gamePage(OWN_VILLAGE, scoutReport(5, 6, now), 'reports'))
    await expect(page.getByRole('status')).toHaveText(
      'Read Sample Player: 1 village. The request for that village asks for the other of resources and defenses, so the scout report was not sent on.',
    )
    // A report of its defenses is the one that request waits for. The made-up group
    // has no channel in Discord, so the report has nowhere to be posted.
    await copyAndPaste(
      context,
      page,
      gamePage(OWN_VILLAGE, scoutReport(5, 6, now, DEFENSES), 'reports'),
    )
    await expect(page.getByRole('status')).toHaveText(
      'Read Sample Player: 1 village. The scout report could not be posted in Discord. Paste it again in a while.',
    )

    await copyAndPaste(context, page, gamePage(OWN_VILLAGE, scoutReport(3, 4, yesterday), 'reports'))
    await expect(page.getByRole('status')).toHaveText(
      'Read Sample Player: 1 village. The scout report is from before the scouting was asked for, so it was not sent on. Scout the village again.',
    )

    // The made-up group has no channel in Discord, so the report has nowhere to be
    // posted, and the request it would answer stays open.
    await copyAndPaste(context, page, gamePage(OWN_VILLAGE, scoutReport(3, 4, now), 'reports'))
    await expect(page.getByRole('status')).toHaveText(
      'Read Sample Player: 1 village. The scout report could not be posted in Discord. Paste it again in a while.',
    )
    await expect(page.getByRole('listitem').filter({ hasText: 'Other Village (3|4)' })).toBeVisible()

    // A report the parser cannot read is said to be unread, and the rest of the page is still read.
    await copyAndPaste(
      context,
      page,
      gamePage(OWN_VILLAGE, scoutReport(3, 4, now).replace(reportDate(now), 'today'), 'reports'),
    )
    await expect(page.getByRole('status')).toHaveText(
      'Read Sample Player: 1 village. The scout report on the page could not be read, and the problem was reported.',
    )
    const reported = await user.db.query(
      'select parser, page from parser_failures where gameworld = $1',
      [host],
    )
    expect(reported.rows).toEqual([{ parser: 'scoutReport', page: '/reports' }])
  } finally {
    if (gameworld) await user.db.query('delete from parser_failures where gameworld = $1', [gameworld])
    await user.remove()
  }
})
