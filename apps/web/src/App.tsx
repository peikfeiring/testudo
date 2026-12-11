import { useCallback, useEffect, useState } from 'react'
import { Call } from './Call.tsx'
import { Dashboard } from './Dashboard.tsx'
import { Formation, type Shield } from './Formation.tsx'
import { Groups, type Conflict, type Group } from './Groups.tsx'
import { GroupSettings } from './GroupSettings.tsx'
import { NewCall } from './NewCall.tsx'
import { go, Link, usePath } from './route.tsx'
import { NewScoutRequest } from './Scouting.tsx'
import { Settings } from './Settings.tsx'
import { Tools } from './Tools.tsx'

type User = { id: number; discordUsername: string; canCreateGroups: boolean; isOwner: boolean }

const CHOSEN_GROUP = 'testudo-group'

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
  const groupPath = /^\/groups\/(\d+)(\/call|\/scout|\/settings|\/tools)?$/.exec(path)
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
            <button className="button-quiet button-small" onClick={signOut}>
              Sign out
            </button>
          </div>
        )}
      </header>

      {user && group && (!groupPath?.[2] || groupPath[2] === '/tools') && (
        <nav className="group-nav" aria-label="Pages">
          <Link to={`/groups/${group.id}`} aria-current={groupPath?.[2] ? undefined : 'page'}>
            Dashboard
          </Link>
          <Link
            to={`/groups/${group.id}/tools`}
            aria-current={groupPath?.[2] ? 'page' : undefined}
          >
            Tools
          </Link>
        </nav>
      )}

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
