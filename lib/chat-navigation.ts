import { Prisma } from "@prisma/client";
import { z } from "zod";
import { readChatPins } from "@/lib/chat-pin-data";
import { prisma } from "@/lib/prisma";
import { chatIdSchema, conversationWhere, directMessageSelect, isEligiblePeer, summarizeDirectMessage } from "@/lib/member-chat";
import { groupMessageSelect, membership, summarizeGroupMessage, visibleTo } from "@/lib/group-chat";

export const chatNavigationTarget = z.object({ kind: z.enum(["direct", "group"]), id: chatIdSchema }).strict();
export const chatPinAction = z.object({
  target: chatNavigationTarget, messageId: chatIdSchema, pinned: z.boolean(),
}).strict();
type Target = z.infer<typeof chatNavigationTarget>;
type Scope = { where: Prisma.ChatMessageWhereInput; joinedAt: Date | null; canPin: boolean };

async function scope(db: Prisma.TransactionClient, viewerId: string, target: Target): Promise<Scope | null> {
  if (target.kind === "group") {
    const access = await membership(db, viewerId, target.id);
    return access ? { where: visibleTo(access.joinedAt, target.id), joinedAt: access.joinedAt,
      canPin: access.group.managerId === viewerId } : null;
  }
  return await isEligiblePeer(db, viewerId, target.id)
    ? { where: conversationWhere(viewerId, target.id), joinedAt: null, canPin: true } : null;
}

export async function readChatWindow(viewerId: string, target: Target, id: string) {
  return prisma.$transaction(async (db) => {
    const access = await scope(db, viewerId, target);
    if (!access) return null;
    const targetRow = await db.chatMessage.findFirst({
      where: { AND: [access.where, { id, deletedAt: null }] },
      select: { createdAt: true },
    });
    if (!targetRow) return null;
    // Keep an isolated, bounded window. Do not mix it with the latest page,
    // which would imply messages in the gap had already been loaded.
    const { createdAt } = targetRow;
    const prior = { AND: [access.where, { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: id } }] }] };
    const after = { AND: [access.where, { OR: [{ createdAt: { gt: createdAt } }, { createdAt, id: { gte: id } }] }] };
    const earlier = [{ createdAt: "desc" }, { id: "desc" }] as const;
    const later = [{ createdAt: "asc" }, { id: "asc" }] as const;
    if (access.joinedAt) {
      const joinedAt = access.joinedAt;
      const older = await db.chatMessage.findMany({ where: prior, take: 20, orderBy: [...earlier], select: groupMessageSelect });
      const newer = await db.chatMessage.findMany({ where: after, take: 21, orderBy: [...later], select: groupMessageSelect });
      return { messages: [...older.reverse(), ...newer].map((row) => summarizeGroupMessage(row, joinedAt)) };
    }
    const older = await db.chatMessage.findMany({ where: prior, take: 20, orderBy: [...earlier], select: directMessageSelect });
    const newer = await db.chatMessage.findMany({ where: after, take: 21, orderBy: [...later], select: directMessageSelect });
    return { messages: [...older.reverse(), ...newer].map(summarizeDirectMessage) };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function changeChatPin(viewerId: string, input: z.infer<typeof chatPinAction>) {
  return prisma.$transaction(async (db) => {
    const access = await scope(db, viewerId, input.target);
    if (!access?.canPin) return null;
    const next = input.pinned ? new Date() : null;
    const active = { AND: [access.where, { id: input.messageId, deletedAt: null }] };
    const current = await db.chatMessage.findFirst({ where: active, select: { pinnedAt: true } });
    if (!current) return null;
    if (!!current.pinnedAt === input.pinned) return current;
    const changed = await db.chatMessage.updateMany({ where: active, data: { pinnedAt: next } });
    return changed.count === 1 ? { pinnedAt: next } : null;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export function listPinsForConversation(viewerId: string, target: Target) {
  return prisma.$transaction(async (db) => {
    const access = await scope(db, viewerId, target);
    return access ? readChatPins(db, access.where) : null;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
