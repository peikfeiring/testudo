import type { ExtensionMessage, WebMessage } from '@testudo/protocol'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Call } from './Call.tsx'
import { Dashboard } from './Dashboard.tsx'
import { Formation, type Shield } from './Formation.tsx'
import { Groups, type Conflict, type Group } from './Groups.tsx'
import { GroupSettings } from './GroupSettings.tsx'
import { NewCall } from './NewCall.tsx'
import { go, Link, usePath } from './route.tsx'
import { Settings } from './Settings.tsx'

type User = { id: number; discordUsername: string; canCreateGroups: boolean; isOwner: boolean }

const CHOSEN_GROUP = 'testudo-group'

const sendToExtension = (message: WebMessage) => window.postMessage(message, location.origin)

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [extensionPresent, setExtensionPresent] = useState(false)
  const [extensionConnected, setExtensionConnected] = useState(false)
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [conflicts, setConflicts] = useState<Conflict[]>([])
  const [disconnected, setDisconnected] = useState(false)
  const pairingStarted = useRef(false)
  const path = usePath()

  const loadUser = useCallback(
    () =>
      fetch('/api/me')
        .then((res) => (res.ok ? res.json() : null))
        .then(setUser)
        .catch(() => setUser(null)),
    [],
  )
  useEffect(() => void loadUser(), [loadUser])

  useEffect(() => {
    if (!user) return
    function onMessage(event: MessageEvent) {
      if (event.source !== window || event.data?.from !== 'testudo-extension') return
      setExtensionPresent(true)
      setExtensionConnected((event.data as ExtensionMessage).paired)
    }
    window.addEventListener('message', onMessage)
    sendToExtension({ from: 'testudo-web' })
    return () => window.removeEventListener('message', onMessage)
  }, [user])

  const loadGroups = useCallback(async () => {
    const res = await fetch('/api/groups')
    if (!res.ok) return
    const body = await res.json()
    setGroups(body.groups)
    setConflicts(body.conflicts)
  }, [])
  useEffect(() => {
    if (user) void loadGroups()
  }, [user, loadGroups])

  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST' })
    setUser(null)
    setGroups(null)
  }

  // Pairing counts as started, or this page would pair the browser straight back.
  // It pairs again the next time the page is loaded.
  async function disconnectExtensions() {
    const res = await fetch('/api/extension/unpair', { method: 'POST' })
    if (!res.ok) return
    pairingStarted.current = true
    setDisconnected(true)
    sendToExtension({ from: 'testudo-web' })
  }

  // The backend gives a token only to somebody in a group, so pairing waits for one.
  const inGroup = !!groups?.length
  useEffect(() => {
    if (!inGroup || !extensionPresent || extensionConnected || pairingStarted.current) return
    pairingStarted.current = true
    void fetch('/api/extension/pair', { method: 'POST' }).then(async (res) => {
      if (res.ok) sendToExtension({ from: 'testudo-web', token: (await res.json()).token })
    })
  }, [inGroup, extensionPresent, extensionConnected])

  if (user === undefined) return null

  const shields: Shield[] = [
    { name: 'Discord', state: user ? 'signed in' : 'not signed in', locked: !!user },
    {
      name: 'Group',
      state: !inGroup ? 'none yet' : groups.length === 1 ? groups[0]!.name : `${groups.length} groups`,
      locked: inGroup,
    },
    {
      name: 'Extension',
      state: extensionConnected
        ? 'connected'
        : extensionPresent && !inGroup
          ? 'waits for a group'
          : 'not connected',
      locked: extensionConnected,
    },
  ]
  const locked = shields.filter((shield) => shield.locked).length

  const callId = /^\/calls\/(\d+)$/.exec(path)?.[1]
  const groupPath = /^\/groups\/(\d+)(\/call|\/settings)?$/.exec(path)
  const withId = (id: string | null | undefined) =>
    groups?.find((candidate) => String(candidate.id) === id)
  // The dashboard at / shows the group chosen last time, or the first one.
  const group = groupPath
    ? withId(groupPath[1])
    : path === '/'
      ? (withId(localStorage.getItem(CHOSEN_GROUP)) ?? groups?.[0])
      : undefined

  function chooseGroup(id: string) {
    localStorage.setItem(CHOSEN_GROUP, id)
    go(`/groups/${id}`)
  }

  // A new group opens on its dashboard, which sends its admin on to choose the alliance.
  async function groupsChanged(createdGroupId?: number) {
    await loadGroups()
    if (createdGroupId !== undefined) chooseGroup(String(createdGroupId))
  }

  return (
    <div className="page">
      <header className="masthead">
        <Link className="wordmark" to="/">
          Testudo
        </Link>
        {group && (
          <select
            className="group-select"
            aria-label="Group"
            value={group.id}
            onChange={(event) => chooseGroup(event.target.value)}
          >
            {groups?.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name} · {option.gameworld}
              </option>
            ))}
          </select>
        )}
        {user && (
          <div className="account">
            <span className="account-name">{user.discordUsername}</span>
            {user.canCreateGroups && (
              <Link className="button-quiet button-small" to="/groups">
                Groups
              </Link>
            )}
            {user.isOwner && (
              <Link className="button-quiet button-small" to="/settings">
                Settings
              </Link>
            )}
            {inGroup && (
              <button
                className="button-quiet button-small"
                title="Every browser paired with your account stops syncing. One with the extension pairs again when you next open Testudo in it."
                disabled={disconnected}
                onClick={() => void disconnectExtensions()}
              >
                {disconnected ? 'Extensions disconnected' : 'Disconnect extensions'}
              </button>
            )}
            <button className="button-quiet button-small" onClick={signOut}>
              Sign out
            </button>
          </div>
        )}
      </header>

      <main>
        {user?.isOwner && path === '/settings' ? (
          <Settings onChanged={() => void loadUser()} />
        ) : user && callId ? (
          <Call id={callId} userId={user.id} />
        ) : user && !groups ? null : user && groups && path === '/groups' ? (
          <>
            <header className="page-head">
              <Link className="back" to="/">
                Dashboard
              </Link>
              <h1 className="headline">Groups</h1>
            </header>
            <Groups
              groups={groups}
              conflicts={conflicts}
              canCreate={user.canCreateGroups}
              onChanged={(createdGroupId) => void groupsChanged(createdGroupId)}
            />
          </>
        ) : user && group && groupPath?.[2] === '/settings' ? (
          <GroupSettings group={group} userId={user.id} />
        ) : group && groupPath?.[2] ? (
          <NewCall group={group} />
        ) : group ? (
          <Dashboard
            group={group}
            extensionConnected={extensionConnected}
            conflicts={conflicts}
          />
        ) : (
          <>
            <Formation shields={shields}>
              {!user ? (
                <>
                  <h1 className="headline">Shields together.</h1>
                  <p className="lede">
                    Testudo keeps your Travian alliance's defense calls up to date from the game
                    itself. Three shields put you in formation, and the first is signing in.
                  </p>
                  <a className="button" href="/api/auth/discord">
                    Sign in with Discord
                  </a>
                </>
              ) : locked === shields.length ? (
                <>
                  <h1 className="headline">In formation.</h1>
                  <p className="lede">
                    To sync your account, open the game, click the Testudo extension and press Send this page. Nothing is read from the game until you do.
                  </p>
                </>
              ) : (
                <>
                  <h1 className="headline">{locked} of 3 shields locked.</h1>
                  <p className="lede">
                    {inGroup
                      ? 'Install the Testudo browser extension. This page notices it by itself and locks the last shield.'
                      : user.canCreateGroups
                        ? "Join your alliance's Discord server to be added to its group, or create a group below."
                        : "Join your alliance's Discord server. You are added to its group the next time you open this page."}
                  </p>
                </>
              )}
            </Formation>

            {user && groups && (
              <Groups
                groups={groups}
                conflicts={conflicts}
                canCreate={user.canCreateGroups}
                onChanged={(createdGroupId) => void groupsChanged(createdGroupId)}
              />
            )}
          </>
        )}
      </main>
    </div>
  )
}
