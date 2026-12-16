import { expect, test } from '@playwright/test'
import { copyAndPaste, createSignedInUser, WEB_URL } from './harness.ts'

const UNITS = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9', 'u10', 'uhero']
// The troops tab of the village statistics as the game lays it out, showing the
// troops that belong to each village: one row a village, one column a unit.
const statistics = (rows: { id: number; name: string; x: number; y: number; counts: string[] }[]) =>
  `<!doctype html><title>Travian</title>
<div id="content" class="village3 village3Troops">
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
</div>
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
    await expect(mine.nth(0)).toContainText('1,250 Legionnaire · 40 Praetorian · 3 Settler · 1 Hero')
    await expect(mine.nth(1)).toContainText('Second (2|2)')
    await expect(mine.nth(1)).toContainText('No troops')
    await expect(page.getByText('Another Player')).toBeHidden()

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
  } finally {
    await user.remove()
  }
})
