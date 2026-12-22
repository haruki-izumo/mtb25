import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { chatIdSchema, isEligiblePeer } from "@/lib/member-chat";
import { membership } from "@/lib/group-chat";

export const muteConversationSchema = z.object({ kind: z.enum(["direct", "group"]), id: chatIdSchema }).strict();
export const muteChangeSchema = muteConversationSchema.extend({ muted: z.boolean() });
type Conversation = z.infer<typeof muteConversationSchema>;

async function authorizedTeam(db: Prisma.TransactionClient, viewerId: string, c: Conversation) {
  if (c.kind === "group") return (await membership(db, viewerId, c.id))?.group.teamId ?? null;
  if (!await isEligiblePeer(db, viewerId, c.id)) return null;
  return (await db.user.findUnique({ where: { id: viewerId }, select: { teamId: true } }))?.teamId ?? null;
}

export async function getChatMute(viewerId: string, c: Conversation) {
  return prisma.$transaction(async db => {
    const teamId = await authorizedTeam(db, viewerId, c);
    if (!teamId) return null;
    return !!await db.chatConversationMute.findUnique({
      where: { userId_teamId_kind_conversationId: { userId: viewerId, teamId, kind: c.kind, conversationId: c.id } },
      select: { userId: true },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function setChatMute(viewerId: string, c: Conversation, muted: boolean) {
  return prisma.$transaction(async db => {
    const teamId = await authorizedTeam(db, viewerId, c);
    if (!teamId) return null;
    const key = { userId: viewerId, teamId, kind: c.kind, conversationId: c.id };
    if (muted) await db.chatConversationMute.createMany({ data: [key], skipDuplicates: true });
    else await db.chatConversationMute.deleteMany({ where: key });
    return muted;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
