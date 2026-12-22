import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { chatIdSchema } from "@/lib/member-chat";

const fields = { action: z.literal("typing"), active: z.boolean() };
export const chatTypingSchema = z.union([
  z.object({ ...fields, peerId: chatIdSchema }).strict(),
  z.object({ ...fields, groupId: chatIdSchema }).strict(),
]);

// One short-lived signal per account. Draft contents are never sent or stored.
export async function writeChatTyping(userId: string, input: z.infer<typeof chatTypingSchema>) {
  const peerId = "peerId" in input ? input.peerId : null;
  const groupId = "groupId" in input ? input.groupId : null;
  if (!input.active) {
    await prisma.$executeRaw`DELETE FROM "ChatTyping" WHERE "userId" = ${userId}
      AND "peerId" IS NOT DISTINCT FROM ${peerId}::text AND "groupId" IS NOT DISTINCT FROM ${groupId}::text`;
    return;
  }
  await prisma.$executeRaw`
    INSERT INTO "ChatTyping" ("userId", "teamId", "peerId", "groupId", "expiresAt")
    SELECT viewer.id, viewer."teamId", ${peerId}::text, ${groupId}::text, NOW() + INTERVAL '10 seconds'
    FROM "User" viewer
    WHERE viewer.id = ${userId} AND viewer."role" IN ('MEMBER','ADMIN') AND viewer."teamId" IS NOT NULL
      AND (EXISTS (SELECT 1 FROM "User" peer WHERE peer.id = ${peerId} AND peer.id <> viewer.id
            AND peer."teamId" = viewer."teamId" AND peer."role" IN ('MEMBER','ADMIN'))
        OR EXISTS (SELECT 1 FROM "ChatGroupMember" access JOIN "ChatGroup" grp ON grp.id = access."groupId"
            WHERE access."userId" = viewer.id AND grp.id = ${groupId} AND grp."teamId" = viewer."teamId"))
    ON CONFLICT ("userId") DO UPDATE SET "teamId" = EXCLUDED."teamId", "peerId" = EXCLUDED."peerId",
      "groupId" = EXCLUDED."groupId", "expiresAt" = EXCLUDED."expiresAt"
    WHERE "ChatTyping"."expiresAt" <= NOW() + INTERVAL '8 seconds'
      OR "ChatTyping"."peerId" IS DISTINCT FROM EXCLUDED."peerId"
      OR "ChatTyping"."groupId" IS DISTINCT FROM EXCLUDED."groupId"
      OR "ChatTyping"."teamId" IS DISTINCT FROM EXCLUDED."teamId"`;
}

export async function readChatTyping(viewerId: string, id: string, group: boolean) {
  const [row] = group ? await prisma.$queryRaw<{ ms: number | null }[]>`
    SELECT FLOOR(EXTRACT(EPOCH FROM (MAX(p."expiresAt") - NOW())) * 1000)::int AS ms
    FROM "ChatTyping" p
    JOIN "ChatGroup" grp ON grp.id = p."groupId" AND grp."teamId" = p."teamId"
    JOIN "User" author ON author.id = p."userId" AND author."teamId" = grp."teamId" AND author."role" IN ('MEMBER','ADMIN')
    JOIN "ChatGroupMember" sender ON sender."groupId" = grp.id AND sender."userId" = author.id
    JOIN "User" viewer ON viewer.id = ${viewerId} AND viewer."teamId" = grp."teamId" AND viewer."role" IN ('MEMBER','ADMIN')
    JOIN "ChatGroupMember" reader ON reader."groupId" = grp.id AND reader."userId" = viewer.id
    WHERE p."groupId" = ${id} AND author.id <> viewer.id AND p."expiresAt" > NOW()
      AND GREATEST(sender."joinedAt",reader."joinedAt") AT TIME ZONE 'UTC' <= p."expiresAt" - INTERVAL '10 seconds'` :
  await prisma.$queryRaw<{ ms: number | null }[]>`
    SELECT FLOOR(EXTRACT(EPOCH FROM (p."expiresAt" - NOW())) * 1000)::int AS ms
    FROM "ChatTyping" p
    JOIN "User" author ON author.id = p."userId" AND author."teamId" = p."teamId" AND author."role" IN ('MEMBER','ADMIN')
    JOIN "User" viewer ON viewer.id = p."peerId" AND viewer."teamId" = p."teamId" AND viewer."role" IN ('MEMBER','ADMIN')
    WHERE p."userId" = ${id} AND p."peerId" = ${viewerId} AND p."groupId" IS NULL
      AND author.id <> viewer.id AND p."expiresAt" > NOW()`;
  return Math.max(0, Math.min(10_000, row?.ms ?? 0));
}
