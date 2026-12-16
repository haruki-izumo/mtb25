import { Prisma, type Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const roles: Role[] = ["MEMBER", "ADMIN"];
export const canUseMemberChat = (role: Role) => roles.includes(role);
export const chatIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
export const sendMessageSchema = z.object({
  peerId: chatIdSchema,
  body: z.string().trim().min(1).max(4000).refine((value) => !value.includes("\0")),
}).strict();

const memberSelect = { id: true, name: true } as const;
const messageSelect = { id: true, senderId: true, body: true, createdAt: true } as const;
const orderBy = [{ createdAt: "desc" }, { id: "desc" }] satisfies Prisma.ChatMessageOrderByWithRelationInput[];
const PAGE_SIZE = 50;
type ChatDB = Pick<Prisma.TransactionClient, "user" | "chatMessage">;

function eligibleMember(id: string): Prisma.UserWhereInput {
  return { id, role: { in: roles }, teamId: { not: null } };
}

async function memberTeam(db: ChatDB, id: string) {
  const account = await db.user.findFirst({
    where: eligibleMember(id),
    select: { teamId: true },
  });
  return account?.teamId ?? null;
}

function otherTeamMembers(viewerId: string, teamId: string): Prisma.UserWhereInput {
  return { id: { not: viewerId }, role: { in: roles }, teamId };
}

export async function listChatPeers(viewerId: string) {
  return prisma.$transaction(async (db) => {
    const teamId = await memberTeam(db, viewerId);
    if (!teamId) return [];
    return db.user.findMany({
      where: otherTeamMembers(viewerId, teamId),
      select: memberSelect,
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

function conversationWhere(viewerId: string, peerId: string): Prisma.ChatMessageWhereInput {
  return {
    OR: [
      { senderId: viewerId, recipientId: peerId },
      { senderId: peerId, recipientId: viewerId },
    ],
  };
}

async function isEligiblePeer(db: ChatDB, viewerId: string, peerId: string) {
  if (viewerId === peerId) return false;
  const teamId = await memberTeam(db, viewerId);
  if (!teamId) return false;
  return !!await db.user.findFirst({
    where: { AND: [otherTeamMembers(viewerId, teamId), { id: peerId }] },
    select: { id: true },
  });
}

export async function getChatHistory(viewerId: string, peerId: string, before?: string) {
  return prisma.$transaction(async (db) => {
    if (!await isEligiblePeer(db, viewerId, peerId)) return null;
    const where = conversationWhere(viewerId, peerId);
    // A caller cannot use a cursor from another conversation.
    const cursor = before ? await db.chatMessage.findFirst({
      where: { AND: [where, { id: before }] },
      select: { id: true, createdAt: true },
    }) : null;
    if (before && !cursor) return null;
    const window = cursor ? {
      OR: [
        { createdAt: { lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, id: { lt: cursor.id } },
      ],
    } : undefined;
    const rows = await db.chatMessage.findMany({
      where: window ? { AND: [where, window] } : where,
      select: messageSelect,
      orderBy,
      take: PAGE_SIZE + 1,
    });
    const page = rows.slice(0, PAGE_SIZE);
    return {
      olderCursor: rows.length > PAGE_SIZE ? page[PAGE_SIZE - 1].id : null,
      messages: page.reverse(),
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function sendChatMessage(viewerId: string, input: z.infer<typeof sendMessageSchema>) {
  return prisma.$transaction(async (db) => {
    if (!await isEligiblePeer(db, viewerId, input.peerId)) return null;
    return db.chatMessage.create({
      data: { senderId: viewerId, recipientId: input.peerId, body: input.body },
      select: messageSelect,
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
