/**
 * P3-05: add the missing conversation membership rows for channel members.
 *
 * Before this fix a channel member had a `commons_channel_members` row but no
 * `commons_conversation_members` row, so mute, archive and unread counts did
 * nothing for them.
 *
 * The script prints the work and changes nothing unless you pass --apply.
 * It is safe to run more than once.
 *
 *   SUPABASE_DATABASE_URL=... npx tsx scripts/backfill-channel-membership.ts
 *   SUPABASE_DATABASE_URL=... npx tsx scripts/backfill-channel-membership.ts --apply
 */
import "dotenv/config";
import { and, eq } from "drizzle-orm";

import { getDb, closeDb } from "../server/db";
import { channelMembers, conversationMembers, conversations } from "../drizzle/schema";

async function main() {
  const apply = process.argv.includes("--apply");
  const db = await getDb();
  if (!db) {
    console.error("No database connection. Set SUPABASE_DATABASE_URL.");
    process.exitCode = 1;
    return;
  }

  const channelConversations = await db
    .select({ id: conversations.id, channelId: conversations.channelId })
    .from(conversations)
    .where(eq(conversations.kind, "channel"));

  let missing = 0;
  for (const conversation of channelConversations) {
    if (!conversation.channelId) continue;
    const members = await db
      .select({ userId: channelMembers.userId })
      .from(channelMembers)
      .where(eq(channelMembers.channelId, conversation.channelId));
    for (const member of members) {
      const existing = await db
        .select({ id: conversationMembers.id })
        .from(conversationMembers)
        .where(
          and(
            eq(conversationMembers.conversationId, conversation.id),
            eq(conversationMembers.userId, member.userId),
          ),
        )
        .limit(1);
      if (existing.length) continue;
      missing += 1;
      if (apply) {
        // H2: a join that lands after the read above must not stop the script.
        await db
          .insert(conversationMembers)
          .values({ conversationId: conversation.id, userId: member.userId, requestStatus: "accepted" })
          .onConflictDoNothing();
      }
    }
  }

  console.log(
    `${apply ? "added" : "would add"} ${missing} conversation membership row(s) across ${channelConversations.length} channel conversation(s)`,
  );
  if (!apply && missing > 0) console.log("Run again with --apply to write the rows.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
