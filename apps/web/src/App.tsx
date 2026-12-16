import { useCallback, useEffect, useRef, useState } from 'react'
import { Call } from './Call.tsx'
import { Dashboard } from './Dashboard.tsx'
import { Formation, type Shield } from './Formation.tsx'
import { Groups, NewGroup, type Conflict, type Group } from './Groups.tsx'
import { GroupSettings } from './GroupSettings.tsx'
import { NewCall } from './NewCall.tsx'
import { go, Link, usePath } from './route.tsx'
import { Privacy } from './Privacy.tsx'
import { NewScoutRequest } from './Scouting.tsx'
import { Settings } from './Settings.tsx'
import { Tools } from './Tools.tsx'
import { Troops } from './Troops.tsx'

type User = { id: number; discordUsername: string; canCreateGroups: boolean; isOwner: boolean }

const CHOSEN_GROUP = 'testudo-group'

// What belongs to the person and not to the group they are looking at, behind their name.
function AccountMenu({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  return (
    <div className="account" ref={menu}>
      <button
        className="button-quiet button-small account-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {user.discordUsername}
      </button>
      {open && (
        <div className="account-menu" onClick={() => setOpen(false)}>
          {user.canCreateGroups && <Link to="/groups/new">New group</Link>}
          {user.isOwner && <Link to="/settings">Settings</Link>}
          <button onClick={onSignOut}>Sign out</button>
        </div>
      )}
    </div>
  )
}

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [conflicts, setConflicts] = useState<Conflict[]>([])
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

  const inGroup = !!groups?.length

  if (user === undefined) return null

  const shields: Shield[] = [
    { name: 'Discord', state: user ? 'signed in' : 'not signed in', locked: !!user },
    {
      name: 'Group',
      state: !inGroup ? 'none yet' : groups.length === 1 ? groups[0]!.name : `${groups.length} groups`,
      locked: inGroup,
    },
  ]
  const locked = shields.filter((shield) => shield.locked).length

  const callId = /^\/calls\/(\d+)$/.exec(path)?.[1]
  const groupPath = /^\/groups\/(\d+)(\/call|\/scout|\/settings|\/tools|\/troops)?$/.exec(path)
  const withId = (id: string | null | undefined) =>
    groups?.find((candidate) => String(candidate.id) === id)
  // The dashboard at / shows the group chosen last time, or the first one.
  const group = groupPath
    ? withId(groupPath[1])
    : path === '/'
      ? (withId(localStorage.getItem(CHOSEN_GROUP)) ?? groups?.[0])
      : undefined

  const tab = groupPath?.[2] ?? ''
  const tabs = [
    ['', 'Dashboard'],
    ['/troops', 'Troops'],
    ['/tools', 'Tools'],
    ...(group?.role === 'admin' ? [['/settings', 'Group settings']] : []),
  ]

  function chooseGroup(id: string) {
    localStorage.setItem(CHOSEN_GROUP, id)
    go(`/groups/${id}`)
  }

  // A new group opens on its dashboard, which sends its admin on to choose the alliance.
  async function groupCreated(id: number) {
    await loadGroups()
    chooseGroup(String(id))
  }

  return (
    <div className="page">
      <header className="masthead">
        <Link className="wordmark" to="/">
          Testudo
        </Link>
        {/* Every page of a group names it, so the header does only where there is a choice. */}
        {group && groups && groups.length > 1 && (
          <select
            className="group-select"
            aria-label="Group"
            value={group.id}
            onChange={(event) => chooseGroup(event.target.value)}
          >
            {groups.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name} · {option.gameworld}
              </option>
            ))}
          </select>
        )}
        {user && <AccountMenu user={user} onSignOut={() => void signOut()} />}
      </header>

      {user && group && tabs.some(([to]) => to === tab) && (
        <nav className="group-nav" aria-label="Pages">
          {tabs.map(([to, label]) => (
            <Link
              key={to}
              to={`/groups/${group.id}${to}`}
              aria-current={to === tab ? 'page' : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      )}

      <main>
        {path === '/privacy' ? (
          <Privacy />
        ) : user?.isOwner && path === '/settings' ? (
          <Settings onChanged={() => void loadUser()} />
        ) : user && callId ? (
          <Call id={callId} userId={user.id} />
        ) : user?.canCreateGroups && path === '/groups/new' ? (
          <NewGroup onCreated={(id) => void groupCreated(id)} />
        ) : user && !groups ? null : user && group && groupPath?.[2] === '/settings' ? (
          <GroupSettings group={group} userId={user.id} />
        ) : group && groupPath?.[2] === '/troops' ? (
          <Troops group={group} />
        ) : group && groupPath?.[2] === '/tools' ? (
          <Tools group={group} />
        ) : group && groupPath?.[2] === '/scout' ? (
          <NewScoutRequest group={group} />
        ) : group && groupPath?.[2] ? (
          <NewCall group={group} />
        ) : user && group ? (
          <Dashboard group={group} conflicts={conflicts} userId={user.id} />
        ) : (
          <>
            <Formation shields={shields}>
              {!user ? (
                <>
                  <h1 className="headline">Shields together.</h1>
                  <p className="lede">
                    Testudo keeps your Travian alliance's defense calls up to date from the game
                    pages you paste into it. Two shields put you in formation, and the first is
                    signing in.
                  </p>
                  <a className="button" href="/api/auth/discord">
                    Sign in with Discord
                  </a>
                </>
              ) : locked === shields.length ? (
                <>
                  <h1 className="headline">In formation.</h1>
                  <p className="lede">
                    Open your group to see its defense calls and to send it your game pages.
                  </p>
                </>
              ) : (
                <>
                  <h1 className="headline">
                    {locked} of {shields.length} shields locked.
                  </h1>
                  <p className="lede">
                    {user.canCreateGroups
                      ? "Join your alliance's Discord server to be added to its group, or create a group below."
                      : "Join your alliance's Discord server. You are added to its group the next time you open this page."}
                  </p>
                </>
              )}
            </Formation>

            {user && groups && (
              <Groups groups={groups} conflicts={conflicts} canCreate={user.canCreateGroups} />
            )}
          </>
        )}
      </main>

      <footer className="page-foot">
        <Link to="/privacy">Privacy</Link>
      </footer>
    </div>
  )
}
