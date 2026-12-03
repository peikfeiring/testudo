import { and, eq } from 'drizzle-orm'
import { ComponentType, MessageFlags, TextInputStyle, type Interaction } from 'discord.js'
import { CALL_ACTIONS, type CallAction } from './call-message.ts'
import { cancelCall, isUpkeep, logSentTroops, refusalText, setPledge } from './calls.ts'
import { db } from './db/client.ts'
import { defCalls, groups, users } from './db/schema.ts'
import { syncMembershipsIfStale } from './memberships.ts'

// True when the pressed button sits on the message this Testudo posted for the call.
// Anything else is left unanswered: the bot does nothing in a Discord server without
// a group, and another Testudo running on the same bot answers for its own calls.
export async function isOurCallMessage(
  callId: number,
  guildId: string | null,
  messageId: string | undefined,
) {
  if (!Number.isInteger(callId) || !guildId || !messageId) return false
  const [call] = await db
    .select({ id: defCalls.id })
    .from(defCalls)
    .innerJoin(groups, eq(groups.id, defCalls.groupId))
    .where(
      and(
        eq(defCalls.id, callId),
        eq(defCalls.discordMessageId, messageId),
        eq(groups.discordGuildId, guildId),
      ),
    )
  return !!call
}

// Does what the button says for the Discord user who pressed it. Returns what to
// tell them in private, or null when the updated call message says it all.
export async function pressCallButton(
  discordUser: { id: string; username: string },
  callId: number,
  action: CallAction,
  upkeepText = '',
) {
  // Pressing a button is enough to take part: no visit to the web UI is needed first.
  const [user] = await db
    .insert(users)
    .values({ discordUserId: discordUser.id, discordUsername: discordUser.username })
    .onConflictDoUpdate({
      target: users.discordUserId,
      set: { discordUsername: discordUser.username },
    })
    .returning({ id: users.id, discordUserId: users.discordUserId })
  await syncMembershipsIfStale(user!)

  let refusal
  if (action === 'cancel') {
    refusal = await cancelCall(user!.id, callId)
  } else if (action === 'sent') {
    const upkeep = Number(upkeepText.replace(/[\s.,]/g, ''))
    if (!Number.isInteger(upkeep) || !isUpkeep(upkeep)) {
      return 'Write the crop upkeep of the troops you sent as a whole number, like 2500.'
    }
    refusal = await logSentTroops(user!.id, callId, upkeep)
  } else {
    refusal = await setPledge(user!.id, callId, action)
  }
  return refusal && refusalText(refusal)
}

export async function onInteraction(interaction: Interaction) {
  if (!interaction.isButton() && !interaction.isModalSubmit()) return
  if (interaction.isModalSubmit() && !interaction.isFromMessage()) return
  const [prefix, id, action] = interaction.customId.split(':')
  const callId = Number(id)
  if (prefix !== 'call' || !CALL_ACTIONS.some((known) => known === action)) return
  if (!(await isOurCallMessage(callId, interaction.guildId, interaction.message.id))) return

  if (interaction.isButton() && action === 'sent') {
    await interaction.showModal({
      custom_id: interaction.customId,
      title: 'Log sent troops',
      components: [
        {
          type: ComponentType.ActionRow,
          components: [
            {
              type: ComponentType.TextInput,
              custom_id: 'upkeep',
              label: 'Crop upkeep of the troops you sent',
              style: TextInputStyle.Short,
              required: true,
              max_length: 12,
            },
          ],
        },
      ],
    })
    return
  }

  await interaction.deferUpdate()
  const reply = await pressCallButton(
    interaction.user,
    callId,
    action as CallAction,
    interaction.isModalSubmit() ? interaction.fields.getTextInputValue('upkeep') : '',
  )
  if (reply) await interaction.followUp({ content: reply, flags: MessageFlags.Ephemeral })
}
