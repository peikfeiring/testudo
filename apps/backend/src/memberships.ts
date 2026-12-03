import { and, eq, notInArray, sql } from 'drizzle-orm'
import { db } from './db/client.ts'
import { groups, memberships, users } from './db/schema.ts'
import { guildMember } from './discord.ts'

// A member's role: the higher of what Discord gives and what an admin added by hand.
// Postgres orders the enum as it is declared (member, def_leader, admin), and
// greatest() skips the null of a member nothing was added to.
export const roleOf = sql<
  (typeof memberships.$inferSelect)['role']
>`greatest(${memberships.role}, ${memberships.givenRole})`

// Brings a user's memberships in line with Discord: a member of a group's Discord
// server is a member of the group, with a role taken from their Discord roles.
// Returns the groups the user could not join because they already belong to
// another group on the same gameworld.
export async function syncMemberships(user: { id: number; discordUserId: string }) {
  const allGroups = await db.select().from(groups)
  const current = await db.select().from(memberships).where(eq(memberships.userId, user.id))

  const members = new Map<string, Awaited<ReturnType<typeof guildMember>>>()
  for (const guildId of new Set(allGroups.map((group) => group.discordGuildId))) {
    members.set(guildId, await guildMember(guildId, user.discordUserId))
  }

  // Groups the user is already in come first, so a new group never displaces one.
  const isCurrent = (group: { id: number }) => current.some((m) => m.groupId === group.id)
  const ordered = allGroups.toSorted(
    (a, b) => Number(isCurrent(b)) - Number(isCurrent(a)) || a.id - b.id,
  )

  const keptByGameworld = new Map<number, (typeof allGroups)[number]>()
  const kept: (typeof memberships.$inferInsert)[] = []
  const conflicts: { group: string; keptGroup: string }[] = []
  for (const group of ordered) {
    const member = members.get(group.discordGuildId)
    if (!member) continue
    const holder = keptByGameworld.get(group.gameworldId)
    if (holder) {
      conflicts.push({ group: group.name, keptGroup: holder.name })
      continue
    }
    keptByGameworld.set(group.gameworldId, group)
    kept.push({
      groupId: group.id,
      gameworldId: group.gameworldId,
      userId: user.id,
      role: member.canManage
        ? 'admin'
        : group.defLeaderRoleId === null || member.roleIds.includes(group.defLeaderRoleId)
          ? 'def_leader'
          : 'member',
    })
  }

  await db.transaction(async (tx) => {
    await tx.delete(memberships).where(
      and(
        eq(memberships.userId, user.id),
        notInArray(memberships.groupId, [0, ...kept.map((m) => m.groupId)]),
      ),
    )
    for (const membership of kept) {
      await tx
        .insert(memberships)
        .values(membership)
        .onConflictDoUpdate({
          target: [memberships.groupId, memberships.userId],
          set: { role: membership.role },
        })
    }
    await tx.update(users).set({ membershipsSyncedAt: new Date() }).where(eq(users.id, user.id))
  })
  return conflicts
}

const FRESH_MS = 10 * 60 * 1000

// Each sync asks Discord about the user, which is too slow and too rate-limited to
// do on every request from the extension. So those requests accept memberships up
// to ten minutes old, and that is how long a removed member can keep syncing.
export async function syncMembershipsIfStale(user: { id: number; discordUserId: string }) {
  const [row] = await db
    .select({ syncedAt: users.membershipsSyncedAt })
    .from(users)
    .where(eq(users.id, user.id))
  if (!row?.syncedAt || Date.now() - row.syncedAt.getTime() > FRESH_MS) {
    await syncMemberships(user)
  }
}
