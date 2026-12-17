import type { DefCall, GroupStatus, TroopsToConfirm } from '@testudo/protocol'
import { useCallback, useEffect, useRef, useState } from 'react'
import { amount, coordinates, Countdown, Progress, Wall } from './callParts.tsx'
import { Shields } from './Formation.tsx'
import { ROLE_LABEL, type Conflict, type Group } from './Groups.tsx'
import { sendPastedPage, type Pasted } from './paste.ts'
import { readiness, span, type Check } from './readiness.ts'
import { Link } from './route.tsx'
import { ScoutRequests } from './Scouting.tsx'
import { namedUnits } from './units.ts'

const REFRESH_MS = 10_000

const plural = (count: number, one: string, many = `${one}s`) =>
  `${amount(count)} ${count === 1 ? one : many}`

const COPY_AGAIN =
  'In the game, select the whole page and copy it, then paste it here: Ctrl+A, Ctrl+C and Ctrl+V, with ⌘ for Ctrl on a Mac.'

const ON_A_MAC = /Mac|iPhone|iPad/.test(navigator.platform)
const keys = (letter: string) => (ON_A_MAC ? `⌘${letter}` : `Ctrl+${letter}`)

const SCOUT_REPORT = {
  posted: ' The scout report was posted in Discord for whoever asked for it.',
  not_asked:
    ' Nobody has asked for that village to be scouted, so the scout report was not sent on.',
  other_kind:
    ' The request for that village asks for the other of resources and defenses, so the scout report was not sent on.',
  too_old:
    ' The scout report is from before the scouting was asked for, so it was not sent on. Scout the village again.',
  not_posted: ' The scout report could not be posted in Discord. Paste it again in a while.',
}

function pastedText(pasted: Pasted, gameworld: string) {
  if (pasted.outcome === 'not_a_page') return `That is not a page of the game. ${COPY_AGAIN}`
  if (pasted.outcome === 'unreadable') {
    return 'Testudo could not read this page. The problem was reported.'
  }
  if (pasted.outcome === 'not_sent') return 'The page did not reach Testudo. Paste it again.'
  const { result, account } = pasted
  if (!result.synced) {
    return result.reason === 'no_group'
      ? 'You are no longer in this group.'
      : `Testudo does not find ${account} with these villages on the map of ${gameworld}. A new account can take a day to appear. A page from another gameworld belongs in that gameworld's group.`
  }
  const troops = pasted.troopsUnread
    ? '. The troops on the page could not be read, and the problem was reported'
    : pasted.reinforcements > 0
      ? ` and ${plural(pasted.reinforcements, 'reinforcement')} on the way`
      : ''
  const scouted = pasted.scoutReportUnread
    ? ' The scout report on the page could not be read, and the problem was reported.'
    : result.scoutReport
      ? SCOUT_REPORT[result.scoutReport]
      : ''
  const attacks = pasted.attacksUnread
    ? ' The attacks on the page could not be read, and the problem was reported.'
    : pasted.attacks > 0
      ? ` ${plural(pasted.attacks, 'attack')} on the village ${pasted.attacks === 1 ? 'is' : 'are'} on the way.` +
        (result.drafts ? ' Nobody has called for defense yet.' : '')
      : ''
  const owned = pasted.villageTroopsUnread
    ? ' The troops of the villages could not be read, and the problem was reported.'
    : pasted.villageTroopsPartial
      ? " The rally point lists only some of its troop movements, so not all of the village's troops could be counted." +
        (result.troopsToConfirm
          ? ' Say below whether they replace the troops kept for the village.'
          : ' The troops tab of the village statistics gives them all.')
      : pasted.troopVillages > 0
        ? ` The troops of ${plural(pasted.troopVillages, 'village')} were read.`
        : ''
  return `Read ${account}: ${plural(pasted.villages, 'village')}${troops}.${owned}${scouted}${attacks}`
}

// Troops that a page gave while leaving some out, beside those kept for the village,
// for the player to say which stand.
function TroopsChoice({
  choice: { villageId, name, kept, given },
  onChosen,
}: {
  choice: TroopsToConfirm
  onChosen: (said: string) => void
}) {
  async function update() {
    const res = await fetch('/api/ingest/troops', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ villageId, units: given.units }),
    }).catch(() => null)
    onChosen(
      res?.ok
        ? `The troops of ${name} were updated.`
        : `The troops of ${name} could not be updated. Paste the page again.`,
    )
  }

  const figures = [
    ...namedUnits({ ...kept.units, ...given.units }).map(({ unit, name }) => ({
      name,
      kept: kept.units[unit] ?? 0,
      given: given.units[unit] ?? 0,
    })),
    { name: 'Upkeep', kept: kept.upkeep, given: given.upkeep },
  ]
  return (
    <div className="troops-choice">
      <table>
        <caption>Troops of {name}</caption>
        <thead>
          <tr>
            <td />
            <th scope="col">
              Kept{kept.partial && ', not all'}
              <small>read {span(Date.now() - Date.parse(kept.readAt))} ago</small>
            </th>
            <th scope="col">
              This page
              <small>not all counted</small>
            </th>
          </tr>
        </thead>
        <tbody>
          {figures.map((figure) => (
            <tr key={figure.name} data-differs={figure.kept !== figure.given}>
              <th scope="row">{figure.name}</th>
              <td>{amount(figure.kept)}</td>
              <td>{amount(figure.given)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="form-actions">
        <button className="button button-small" onClick={() => void update()}>
          Update to this page
        </button>
        <button
          className="button-quiet button-small"
          onClick={() => onChosen(`The troops of ${name} were kept as they were.`)}
        >
          Keep
        </button>
      </div>
    </div>
  )
}

// Travian forbids any tool to read the game itself, in the browser or out of it.
// What it allows is that the player copies a page and pastes it into a tool.
function SendPage({
  group,
  checks,
  onSent,
}: {
  group: Group
  // What has been read for the accounts the user plays. Null until that is known.
  checks: Check[] | null
  onSent: () => void
}) {
  const [said, setSaid] = useState('')
  const [drafts, setDrafts] = useState<number[]>([])
  const [choices, setChoices] = useState<TroopsToConfirm[]>([])
  const panel = useRef<HTMLElement>(null)

  // A paste anywhere on the dashboard is a game page being sent, so nobody has to
  // find the box first. The dashboard has no other field to paste into.
  useEffect(() => {
    async function pasted(event: ClipboardEvent) {
      if (!event.clipboardData) return
      event.preventDefault()
      // Copying a page puts it on the clipboard as markup, which is what can be read.
      const html =
        event.clipboardData.getData('text/html') || event.clipboardData.getData('text/plain')
      setSaid('Reading')
      setDrafts([])
      setChoices([])
      panel.current?.scrollIntoView({ block: 'nearest' })
      const sent = await sendPastedPage(html, group.gameworld)
      setSaid(pastedText(sent, group.gameworld))
      if (sent.outcome === 'sent' && sent.result.synced) {
        setDrafts(sent.result.drafts ?? [])
        setChoices(sent.result.troopsToConfirm ?? [])
      }
      onSent()
    }
    const listener = (event: ClipboardEvent) => void pasted(event)
    document.addEventListener('paste', listener)
    return () => document.removeEventListener('paste', listener)
  }, [group.gameworld, onSent])

  const inPlace = checks?.filter((check) => check.locked).length

  return (
    <section className="dash-paste" ref={panel}>
      <div className="card paste-panel">
        <div className="paste-send">
          <h2 className="section-title">Send a game page</h2>
          <p className="paste-why">
            Travian lets no tool read the game, so you bring the page here.
          </p>
          <ol className="paste-steps">
            <li>
              Select the whole game page <kbd>{keys('A')}</kbd>
            </li>
            <li>
              Copy it <kbd>{keys('C')}</kbd>
            </li>
            <li>
              Paste it anywhere on this page <kbd>{keys('V')}</kbd>
            </li>
          </ol>
          <textarea
            className="paste"
            aria-label="Paste a game page"
            placeholder="Paste the page here"
            rows={2}
            value=""
            onChange={() => {}}
          />
          <p className="paste-said" role="status">
            {said}
          </p>
          {drafts.map((callId) => (
            <Link key={callId} className="button button-small" to={`/calls/${callId}`}>
              Call for defense
            </Link>
          ))}
          {choices.map((choice) => (
            <TroopsChoice
              key={choice.villageId}
              choice={choice}
              onChosen={(chosen) => {
                setSaid(chosen)
                setChoices((open) => open.filter((other) => other !== choice))
              }}
            />
          ))}
          <details className="hint">
            <summary>What each page brings</summary>
            <dl className="paste-brings">
              <dt>Any page</dt>
              <dd>Your villages, and which of them have attacks on their way.</dd>
              <dt>Rally point, overview</dt>
              <dd>
                The troops of its village, those you have on their way, and the attacks on their
                way to it.
              </dd>
              <dt>Village statistics, troops tab</dt>
              <dd>The troops of all your villages.</dd>
              <dt>Scout report</dt>
              <dd>The answer to the scouting request for its village.</dd>
            </dl>
          </details>
        </div>
        {checks && (
          <div className="paste-ready">
            <p className="eyebrow">
              {inPlace === checks.length
                ? 'You are all set'
                : `${inPlace} of ${checks.length} in place`}
            </p>
            <Shields shields={checks} compact />
            {checks.map(
              (check) =>
                check.advice && (
                  <p key={check.name} className="notice">
                    {check.advice}
                  </p>
                ),
            )}
          </div>
        )}
      </div>
    </section>
  )
}

// The one thing a group at war watches: how long until the next attack lands.
function NextLanding({ calls }: { calls: DefCall[] }) {
  const [next] = [...calls].sort((a, b) => Date.parse(a.landingAt) - Date.parse(b.landingAt))
  if (!next) return null
  return (
    <Link className="next-landing" to={`/calls/${next.id}`}>
      <span className="eyebrow">Next landing</span>
      <span className="next-landing-clock">
        <Countdown to={next.landingAt} />
      </span>
      <span className="next-landing-where">
        {next.village?.name ?? 'Unknown village'} {coordinates(next)}
      </span>
    </Link>
  )
}

export function Dashboard({
  group,
  conflicts,
  userId,
}: {
  group: Group
  conflicts: Conflict[]
  userId: number
}) {
  const [calls, setCalls] = useState<DefCall[] | null>(null)
  const [status, setStatus] = useState<GroupStatus | null>(null)
  const reload = useRef(() => {})
  const [pastes, setPastes] = useState(0)

  useEffect(() => {
    setCalls(null)
    setStatus(null)
    const load = () => {
      void fetch(`/api/calls?group=${group.id}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => body && setCalls(body.calls))
      void fetch(`/api/groups/${group.id}/status`)
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => body && setStatus(body))
    }
    load()
    reload.current = load
    const timer = setInterval(load, REFRESH_MS)
    return () => clearInterval(timer)
  }, [group.id])

  async function handled(departureId: number) {
    await fetch(`/api/groups/${group.id}/departures/${departureId}/handled`, { method: 'POST' })
    reload.current()
  }

  const sent = useCallback(() => {
    reload.current()
    setPastes((count) => count + 1)
  }, [])

  const coverage = status?.coverage
  const alliance = coverage?.alliance
  const everyoneJoined = !!alliance && alliance.syncedPlayers >= alliance.players

  return (
    <>
      <header className="dash-head">
        <div>
          <p className="eyebrow">
            {group.gameworld} · {ROLE_LABEL[group.role]}
          </p>
          <h1 className="headline">{group.name}</h1>
        </div>
        {calls && <NextLanding calls={calls} />}
      </header>

      <div className="dash">
        <SendPage
          group={group}
          checks={status && readiness(status.mine, Date.now())}
          onSent={sent}
        />

        <div className="dash-main">
          {conflicts.map((conflict) => (
            <p key={conflict.group} className="notice">
              You were not added to {conflict.group}, because you are already in {conflict.keptGroup}{' '}
              on the same gameworld.
            </p>
          ))}

          {status && status.underAttack.length > 0 && (
            <section className="section">
              <h2 className="section-title">
                Villages under attack <span className="count">{status.underAttack.length}</span>
              </h2>
              <div className="card">
                <ul className="rows">
                  {status.underAttack.map((attacked) => (
                    <li key={coordinates(attacked)} className="row row-centered">
                      <span className="row-name">
                        {attacked.village} {coordinates(attacked)}
                      </span>
                      <span className="row-meta">
                        {attacked.account}, read {span(Date.now() - Date.parse(attacked.readAt))} ago
                      </span>
                      {attacked.landed ? (
                        <span className="tag" data-quiet="true">
                          Seen attacks landed
                        </span>
                      ) : (
                        <span className="tag" data-alarm="true">
                          Under attack
                        </span>
                      )}
                      {attacked.callId === null ? (
                        <Link
                          className="button button-small"
                          to={`/groups/${group.id}/call?x=${attacked.x}&y=${attacked.y}`}
                        >
                          Call for defense
                        </Link>
                      ) : calls?.find((call) => call.id === attacked.callId)?.status === 'draft' ? (
                        <Link className="button button-small" to={`/calls/${attacked.callId}`}>
                          Call for defense
                        </Link>
                      ) : (
                        <Link className="link" to={`/calls/${attacked.callId}`}>
                          Open call
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
              <details className="hint">
                <summary>How a village leaves this list</summary>
                <p>
                  The list is as the game showed it on the last page each player sent. A village
                  leaves it when the attacks its rally point showed have landed. If the player sent
                  another page in between, more may be on their way that Testudo has not seen, so it
                  stays listed until they send a page again. So does one whose rally point was not
                  sent.
                </p>
              </details>
            </section>
          )}
          <section className="section">
            <div className="section-head">
              <h2 className="section-title">
                Active def calls {!!calls?.length && <span className="count">{calls.length}</span>}
              </h2>
              <Link className="button button-small" to={`/groups/${group.id}/call`}>
                Call for defense
              </Link>
            </div>
            <div className="card">
              {calls?.length === 0 ? (
                <p className="empty">No village is calling for defense right now.</p>
              ) : (
                <ul className="rows">
                  {calls?.map((call) => (
                    <li key={call.id}>
                      <Link className="row call-row" to={`/calls/${call.id}`}>
                        <span className="row-name">
                          {call.village?.name ?? 'Unknown village'} {coordinates(call)}
                        </span>
                        <span className="row-meta">
                          lands in <Countdown to={call.landingAt} />
                        </span>
                        {call.status === 'draft' ? (
                          <span className="progress">
                            <span className="progress-text">
                              {plural(call.attacks.length, 'attack')} seen
                            </span>
                            <span className="tag" data-alarm="true">
                              Not called yet
                            </span>
                          </span>
                        ) : (
                          <Progress call={call} />
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <ScoutRequests group={group} userId={userId} reloadOn={pastes} />

          {status?.departures && status.departures.length > 0 && (
            <section className="section">
              <div className="section-head">
                <h2 className="section-title">
                  Left the alliance <span className="count">{status.departures.length}</span>
                </h2>
                <span className="section-note">Only def leaders and admins see this</span>
              </div>
              <div className="card">
                <ul className="rows">
                  {status.departures.map((departure) => (
                    <li key={departure.id} className="row row-centered">
                      <span className="row-name">{departure.player}</span>
                      <span className="row-meta departure-about">
                        {departure.gone
                          ? 'Gone from the map'
                          : departure.joined
                            ? `Now in ${departure.joined}`
                            : 'Now in no alliance'}
                        , seen {span(Date.now() - Date.parse(departure.seenAt))} ago
                        {departure.users.length > 0 && `. In Testudo as ${departure.users.join(', ')}`}
                      </span>
                      <button
                        className="button-quiet button-small"
                        onClick={() => void handled(departure.id)}
                      >
                        Handled
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              <details className="hint">
                <summary>What this list shows</summary>
                <p>
                  Players the game's map showed leaving the alliance overnight. Leaving the alliance
                  in the game takes nobody out of its Discord server, and so not out of this group.
                  What one of you marks as handled is gone for all of you.
                </p>
              </details>
            </section>
          )}
        </div>

        {coverage && !everyoneJoined && (
          <section className="dash-side">
            <h2 className="section-title">Alliance status</h2>
            <div className="card">
              <dl className="figures">
                {alliance ? (
                  <div>
                    <dt>{alliance.tag} players in Testudo</dt>
                    <dd>
                      {amount(alliance.syncedPlayers)}
                      <span className="figure-of"> / {amount(alliance.players)}</span>
                    </dd>
                  </div>
                ) : (
                  <div>
                    <dt>Accounts synced</dt>
                    <dd>{amount(coverage.accounts.length)}</dd>
                  </div>
                )}
                <div>
                  <dt>Villages synced</dt>
                  <dd>{amount(coverage.accounts.reduce((sum, account) => sum + account.villages, 0))}</dd>
                </div>
                <div>
                  <dt>People signed in</dt>
                  <dd>{amount(coverage.members)}</dd>
                </div>
              </dl>
              {alliance ? (
                <p className="coverage">
                  <Wall solid={alliance.syncedPlayers} of={alliance.players} />
                  <span>
                    On the map {alliance.tag} has {plural(alliance.players, 'player')},{' '}
                    {plural(alliance.villages, 'village')} and a population of{' '}
                    {amount(alliance.population)}.
                  </span>
                </p>
              ) : (
                group.role === 'admin' && (
                  <p className="coverage">
                    <span>
                      This group is not linked to its alliance yet.{' '}
                      <Link className="link" to={`/groups/${group.id}/settings`}>
                        Choose the alliance
                      </Link>{' '}
                      to see how many of its players are in Testudo.
                    </span>
                  </p>
                )
              )}
              {coverage.accounts.length === 0 ? (
                <p className="empty card-results">
                  No account is synced yet. One appears when a member sends a game page.
                </p>
              ) : (
                <ul className="rows card-results">
                  {coverage.accounts.map((account) => (
                    <li key={account.name} className="row">
                      <span className="row-name">{account.name}</span>
                      <span className="row-meta">
                        {plural(account.villages, 'village')}, population {amount(account.population)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}
      </div>
    </>
  )
}
