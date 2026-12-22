import type { Prisma } from "@prisma/client";
import { resolveMentionIds } from "@/lib/chat-mention-text";

export async function resolveGroupMentions(db: Prisma.TransactionClient, groupId: string, teamId: string, senderId: string, body: string, visibleAt?: Date) {
  if (!body.includes("@[")) return [];
  const members = await db.chatGroupMember.findMany({
    where: { groupId, group: { teamId }, user: { teamId, role: { in: ["MEMBER", "ADMIN"] } },
      ...(visibleAt ? { joinedAt: { lte: visibleAt } } : {}) },
    select: { user: { select: { id: true, name: true } } }, take: 50,
  });
  return resolveMentionIds(body, senderId, members.map(({ user }) => user));
}
