import { expect, test } from '@playwright/test'
import { copyAndPaste, createSignedInUser, WEB_URL } from './harness.ts'

const UNITS = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9', 'u10', 'uhero']
type Row = { id: number; name: string; x: number; y: number; counts: string[] }
// A game page as the game lays it out: what the page is about, and the account and
// its villages in the sidebar.
const gamePage = (content: string, rows: Row[]) => `<!doctype html><title>Travian</title>
${content}
<div id="sidebarBoxActiveVillage"><div class="playerName">Sample Player</div></div>
<div id="sidebarBoxVillageList"><div class="villageList">
  ${rows
    .map(
      (row) => `<div class="listEntry village" data-did="${row.id}">
        <a href="#"><span class="name">${row.name}</span></a>
        <span class="coordinatesGrid"><span class="coordinateX">(${row.x}</span>|<span class="coordinateY">${row.y})</span></span>
      </div>`,
    )
    .join('')}
</div></div>`
// The troops tab of the village statistics, showing the troops that belong to each
// village: one row a village, one column a unit.
const statistics = (rows: Row[]) =>
  gamePage(
    `<div id="content" class="village3 village3Troops">
  <div class="contentNavi tabNavi">
    <div class="container active"><div class="content favor favorKeyown"><a class="tabItem">Own troops</a></div></div>
    <div class="container normal"><div class="content favor favorKeysupport"><a class="tabItem">Support</a></div></div>
  </div>
  <table id="troops">
    <thead><tr><th class="villageName">Village</th>
      ${UNITS.map((unit) => `<td class="unit"><img class="unit ${unit}" alt=""></td>`).join('')}
    </tr></thead>
    <tbody>
      ${rows
        .map(
          (row) => `<tr><td class="villageName"><a href="/building?newdid=${row.id}&id=39">${row.name}</a></td>
            ${row.counts.map((count) => `<td>${count}</td>`).join('')}</tr>`,
        )
        .join('')}
    </tbody>
  </table>
</div>`,
    rows,
  )
// The overview of a village's rally point with its troops at home, under a heading
// that says how many lists of troops follow it.
const rallyPoint = (village: Row, listed: number) =>
  gamePage(
    `<div id="content" class="build buildRallyPoint"><div class="data rallyPointOverviewContainer">
  <div class="filterWrapper"><button class="iconFilter"></button></div>
  <h4 class="spacer">Troops in this village (${listed})</h4>
  <table class="troop_details" data-did="${village.id}">
    <tbody class="units"><tr><th class="coords"></th>
      ${UNITS.map((unit) => `<td class="uniticon"><img class="unit ${unit}" alt=""></td>`).join('')}
    </tr></tbody>
    <tbody class="units last"><tr><th>Troops</th>
      ${village.counts.map((count) => `<td class="unit">${count}</td>`).join('')}
    </tr></tbody>
  </table>
</div></div>`,
    [village],
  )

test('a member pastes the troops of their villages: they see their own, a def leader sees everybody\'s', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const { worldId, groupId } = await user.joinGroup(context)
    await user.db.query(
      `insert into map_villages (gameworld_id, x, y, name, travian_player_id, player_name, population)
       values ($1, 1, 1, 'First', 7, 'Sample Player', 50), ($1, 2, 2, 'Second', 7, 'Sample Player', 50)`,
      [worldId],
    )
    const other = await user.db.query(
      "insert into accounts (group_id, travian_player_id, name) values ($1, 8, 'Another Player') returning id",
      [groupId],
    )
    await user.db.query(
      `insert into villages (group_id, account_id, travian_village_id, name, x, y, troops, troops_read_at)
       values ($1, $2, 41, 'Far Village', 9, 9, '{"u21": 500}', now() - interval '3 hours'),
              ($1, $2, 42, 'Unread Village', 8, 8, null, null)`,
      [groupId, other.rows[0].id],
    )
    await user.signIn(context)

    await page.goto(WEB_URL)
    await copyAndPaste(
      context,
      page,
      statistics([
        { id: 31, name: 'First', x: 1, y: 1, counts: ['1,250', '40', '0', '0', '0', '0', '0', '0', '0', '3', '1'] },
        { id: 32, name: 'Second', x: 2, y: 2, counts: UNITS.map(() => '0') },
      ]),
    )
    await expect(page.getByRole('status')).toHaveText(
      'Read Sample Player: 2 villages. The troops of 2 villages were read.',
    )

    await page.getByRole('link', { name: 'Troops' }).click()
    await expect(page.getByRole('heading', { name: 'Troops', level: 1 })).toBeVisible()
    const mine = page.getByRole('list', { name: 'Villages of Sample Player' }).getByRole('listitem')
    await expect(mine).toHaveCount(2)
    // 1,293 units that eat one crop each, and the hero, who eats six.
    await expect(mine.nth(0)).toContainText('First (1|1)')
    await expect(mine.nth(0)).toContainText('1,299 upkeep, read under a minute ago')
    // Each unit is a drawing with its count, and its name for whoever cannot see the drawing.
    await expect(mine.nth(0).locator('.unit-count')).toHaveText([
      '1,250 Legionnaire',
      '40 Praetorian',
      '3 Settler',
      '1 Hero',
    ])
    await mine.nth(0).locator('.unit-count').first().hover()
    await expect(mine.nth(0).locator('.unit-count').first()).toHaveAttribute('data-name', 'Legionnaire')
    await expect(mine.nth(1)).toContainText('Second (2|2)')
    await expect(mine.nth(1)).toContainText('No troops')
    await expect(page.getByText('Another Player')).toBeHidden()
    await expect(page.getByRole('heading', { name: 'Force of the group' })).toBeHidden()

    // The same group, as one who leads its defense sees it.
    await user.db.query("update memberships set given_role = 'def_leader' where user_id = $1", [user.id])
    await context.unroute('**/api/groups')
    await context.route('**/api/groups', (route) =>
      route.fulfill({
        json: {
          groups: [{ id: groupId, name: 'Sample Group', gameworld: 'a gameworld', role: 'def_leader' }],
          conflicts: [],
        },
      }),
    )
    await page.reload()
    await expect(mine).toHaveCount(2)
    const theirs = page.getByRole('list', { name: 'Villages of Another Player' }).getByRole('listitem')
    await expect(theirs).toHaveCount(2)
    await expect(theirs.nth(0)).toContainText('Far Village (9|9)')
    await expect(theirs.nth(0)).toContainText('500 upkeep, read 3 h ago')
    await expect(theirs.nth(0)).toContainText('500 Phalanx')
    await expect(theirs.nth(1)).toContainText('Unread Village (8|8)')
    await expect(theirs.nth(1)).toContainText('Not read yet')

    // And how strong the group's troops are, day by day, from the first day a page
    // gave any: today, for the two villages pasted above.
    await expect(page.getByRole('heading', { name: 'Force of the group' })).toBeVisible()
    const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    for (const [chart, figures] of [
      // 1,250 Legionnaires, 40 Praetorians and 3 Settlers, against infantry and against cavalry.
      ['Defense', `${today}46,59064,1402`],
      ['Attack', `${today}51,2002`],
    ] as const) {
      const figure = page.getByRole('figure', { name: chart })
      await expect(figure.getByRole('img', { name: `${chart}, day by day` })).toBeVisible()
      await figure.getByText('Show as a table').click()
      await expect(figure.getByRole('row').nth(1)).toHaveText(figures)
    }
  } finally {
    await user.remove()
  }
})

test('a rally point that lists only some of its movements gives troops marked as not all counted, and asks before they replace others', async ({
  context,
  page,
}) => {
  const user = await createSignedInUser()
  try {
    const { worldId } = await user.joinGroup(context)
    await user.db.query(
      `insert into map_villages (gameworld_id, x, y, name, travian_player_id, player_name, population)
       values ($1, 1, 1, 'First', 7, 'Sample Player', 50)`,
      [worldId],
    )
    await user.signIn(context)
    const first = { id: 31, name: 'First', x: 1, y: 1, counts: ['200', ...UNITS.slice(1).map(() => '0')] }
    const village = page.getByRole('list', { name: 'Villages of Sample Player' }).getByRole('listitem')
    const choice = page.getByRole('table', { name: 'Troops of First' })
    const notAll =
      "Read Sample Player: 1 village. The rally point lists only some of its troop movements, so not all of the village's troops could be counted."

    await page.goto(WEB_URL)
    // The heading counts three lists of troops and the page shows one. No troops are
    // kept for the village yet, so these are.
    await copyAndPaste(context, page, rallyPoint(first, 3))
    await expect(page.getByRole('status')).toHaveText(
      `${notAll} The troops tab of the village statistics gives them all.`,
    )
    await expect(choice).toBeHidden()
    await page.getByRole('link', { name: 'Troops' }).click()
    await expect(village).toContainText('At least 200 upkeep, read under a minute ago')
    await expect(village).toContainText('Not all counted')
    await expect(village).toContainText('200 Legionnaire')

    // The village statistics give all of them.
    await page.getByRole('link', { name: 'Dashboard' }).click()
    await copyAndPaste(context, page, statistics([{ ...first, counts: ['350', ...first.counts.slice(1)] }]))
    await expect(page.getByRole('status')).toHaveText(
      'Read Sample Player: 1 village. The troops of 1 village were read.',
    )

    // After which a rally point like the first is shown beside them, and changes
    // nothing if the player keeps what there was.
    await copyAndPaste(context, page, rallyPoint(first, 3))
    await expect(page.getByRole('status')).toHaveText(
      `${notAll} Say below whether they replace the troops kept for the village.`,
    )
    await expect(choice.getByRole('row', { name: /Legionnaire/ })).toHaveText(/Legionnaire\s*350\s*200/)
    await expect(choice.getByRole('row', { name: /Upkeep/ })).toHaveText(/Upkeep\s*350\s*200/)
    await page.getByRole('button', { name: 'Keep' }).click()
    await expect(page.getByRole('status')).toHaveText('The troops of First were kept as they were.')
    await expect(choice).toBeHidden()
    await page.getByRole('link', { name: 'Troops' }).click()
    await expect(village).toContainText('350 upkeep, read under a minute ago')
    await expect(village).not.toContainText('Not all counted')

    // Or replaces them if the player says so.
    await page.getByRole('link', { name: 'Dashboard' }).click()
    await copyAndPaste(context, page, rallyPoint(first, 3))
    await page.getByRole('button', { name: 'Update to this page' }).click()
    await expect(page.getByRole('status')).toHaveText('The troops of First were updated.')
    await expect(choice).toBeHidden()
    await page.getByRole('link', { name: 'Troops' }).click()
    await expect(village).toContainText('At least 200 upkeep, read under a minute ago')
    await expect(village).toContainText('Not all counted')
  } finally {
    await user.remove()
  }
})
