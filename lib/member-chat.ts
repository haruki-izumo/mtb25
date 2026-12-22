import { attachmentSelect } from "@/lib/chat-attachment-select";
import { readChatPins } from "@/lib/chat-pin-data";
import { Prisma, type Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const roles: Role[] = ["MEMBER", "ADMIN"];
export const canUseMemberChat = (role: Role) => roles.includes(role);
export const chatIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const messageBody = z.string().trim().min(1).max(4000).refine((value) => !value.includes("\0"));
export const sendMessageSchema = z.object({
  peerId: chatIdSchema,
  body: messageBody,
  replyToId: chatIdSchema.optional(),
}).strict();
const target = { peerId: chatIdSchema, messageId: chatIdSchema };
export const changeMessageSchema = z.discriminatedUnion("action", [
  z.object({ ...target, action: z.literal("read") }).strict(),
  z.object({ ...target, action: z.literal("edit"), body: messageBody }).strict(),
  z.object({ ...target, action: z.literal("delete") }).strict(),
  z.object({ ...target, action: z.literal("react"), emoji: z.enum(["👍", "❤️", "😂", "🎉", "🔥", "👀"]).nullable() }).strict(),
]);
export const chatSearchSchema = z.string().trim().min(2).max(100).refine((value) => !value.includes("\0"));

const memberSelect = { id: true, name: true } as const;
export const directMessageSelect = {
  id: true, senderId: true, body: true, forwarded: true, pinnedAt: true, createdAt: true, readAt: true, editedAt: true, deletedAt: true,
  replyTo: { select: { id: true, senderId: true, body: true, deletedAt: true } },
  attachment: { select: attachmentSelect },
  reactions: { select: { memberId: true, emoji: true }, orderBy: { memberId: "asc" } },
} satisfies Prisma.ChatMessageSelect;
const orderBy = [{ createdAt: "desc" }, { id: "desc" }] satisfies Prisma.ChatMessageOrderByWithRelationInput[];
const PAGE_SIZE = 50;
type ChatDB = Pick<Prisma.TransactionClient, "user" | "chatMessage" | "chatReaction">;

function eligibleMember(id: string): Prisma.UserWhereInput {
  return { id, role: { in: roles }, teamId: { not: null } };
}
async function memberTeam(db: ChatDB, id: string) {
  const account = await db.user.findFirst({ where: eligibleMember(id), select: { teamId: true } });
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

export type ChatInboxPeer = {
  id: string;
  name: string;
  avatarColor: string;
  preview: string | null;
  latestAt: Date | null;
  latestFromMe: boolean | null;
  unread: number;
};

export async function getChatInbox(viewerId: string) {
  // One bounded, indexed lookup per teammate, without loading all their messages.
  // The viewer's current team and role are checked in the same SQL statement.
  return prisma.$queryRaw<ChatInboxPeer[]>`
    SELECT peer."id", peer."name", peer."avatarColor",
      latest.preview, latest."createdAt" AS "latestAt",
      latest."senderId" = viewer."id" AS "latestFromMe",
      COALESCE(unread.total, 0)::int AS unread
    FROM "User" viewer
    JOIN "User" peer ON peer."teamId" = viewer."teamId" AND peer."id" <> viewer."id"
      AND peer."role" IN ('MEMBER', 'ADMIN')
    LEFT JOIN LATERAL (
      SELECT LEFT(msg."body", 140) AS preview, msg."createdAt", msg."senderId"
      FROM "ChatMessage" msg
      WHERE msg."deletedAt" IS NULL AND (
        (msg."senderId" = viewer."id" AND msg."recipientId" = peer."id") OR
        (msg."senderId" = peer."id" AND msg."recipientId" = viewer."id")
      )
      ORDER BY msg."createdAt" DESC, msg."id" DESC LIMIT 1
    ) latest ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS total FROM "ChatMessage" msg
      WHERE msg."recipientId" = viewer."id" AND msg."senderId" = peer."id"
        AND msg."readAt" IS NULL AND msg."deletedAt" IS NULL
    ) unread ON true
    WHERE viewer."id" = ${viewerId} AND viewer."role" IN ('MEMBER', 'ADMIN')
    ORDER BY latest."createdAt" DESC NULLS LAST, peer."name", peer."id"
  `;
}

export function conversationWhere(viewerId: string, peerId: string): Prisma.ChatMessageWhereInput {
  return {
    OR: [
      { senderId: viewerId, recipientId: peerId },
      { senderId: peerId, recipientId: viewerId },
    ],
  };
}

export async function isEligiblePeer(db: ChatDB, viewerId: string, peerId: string) {
  if (viewerId === peerId) return false;
  const teamId = await memberTeam(db, viewerId);
  if (!teamId) return false;
  return !!await db.user.findFirst({
    where: { AND: [otherTeamMembers(viewerId, teamId), { id: peerId }] },
    select: { id: true },
  });
}

export function summarizeDirectMessage(row: Prisma.ChatMessageGetPayload<{ select: typeof directMessageSelect }>) {
  return { ...row, replyTo: row.replyTo ? { ...row.replyTo, body: row.replyTo.body.slice(0, 140) } : null };
}

export async function getChatHistory(viewerId: string, peerId: string, before?: string) {
  return prisma.$transaction(async (db) => {
    if (!await isEligiblePeer(db, viewerId, peerId)) return null;
    const where = conversationWhere(viewerId, peerId);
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
      select: directMessageSelect, orderBy, take: PAGE_SIZE + 1,
    });
    const page = rows.slice(0, PAGE_SIZE);
    return {
      olderCursor: rows.length > PAGE_SIZE ? page[PAGE_SIZE - 1].id : null,
      messages: page.reverse().map(summarizeDirectMessage),
      ...(before ? {} : { pins: await readChatPins(db, where) }),
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function searchChat(viewerId: string, peerId: string, term: string) {
  return prisma.$transaction(async (db) => {
    if (!await isEligiblePeer(db, viewerId, peerId)) return null;
    // Escape SQL LIKE wildcards; search for the literal text the user entered.
    const literal = term.replace(/[\\%_]/g, "\\$&");
    const rows = await db.chatMessage.findMany({
      where: { AND: [conversationWhere(viewerId, peerId), { deletedAt: null, body: { contains: literal, mode: "insensitive" } }] },
      select: { id: true, senderId: true, createdAt: true, body: true },
      orderBy, take: 30,
    });
    return rows.map((row) => {
      const match = row.body.toLowerCase().indexOf(term.toLowerCase());
      const from = Math.max(0, match - 45);
      return { ...row, body: (from > 0 ? "…" : "") + row.body.slice(from, from + 180) + (row.body.length > from + 180 ? "…" : "") };
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function readForwardableDirectMessage(db: ChatDB, viewerId: string, peerId: string, id: string) {
  if (!await isEligiblePeer(db, viewerId, peerId)) return null;
  return db.chatMessage.findFirst({
    where: { ...conversationWhere(viewerId, peerId), id, deletedAt: null, attachment: { is: null } },
    select: { body: true },
  });
}

export async function sendDirectMessageInTransaction(db: ChatDB, viewerId: string, input: z.infer<typeof sendMessageSchema>, forwarded = false) {
  if (!await isEligiblePeer(db, viewerId, input.peerId)) return null;
  if (input.replyToId && !await db.chatMessage.findFirst({
    where: { AND: [conversationWhere(viewerId, input.peerId), { id: input.replyToId, deletedAt: null }] },
    select: { id: true },
  })) return null;
  return summarizeDirectMessage(await db.chatMessage.create({
    data: { senderId: viewerId, recipientId: input.peerId, body: input.body, replyToId: input.replyToId, forwarded },
    select: directMessageSelect,
  }));
}

export async function sendChatMessage(viewerId: string, input: z.infer<typeof sendMessageSchema>) {
  return prisma.$transaction((db) => sendDirectMessageInTransaction(db, viewerId, input),
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function changeChatMessage(viewerId: string, input: z.infer<typeof changeMessageSchema>) {
  return prisma.$transaction(async (db) => {
    const { messageId, peerId, action } = input;
    if (!await isEligiblePeer(db, viewerId, peerId)) return null;
    const row = await db.chatMessage.findFirst({
      where: { AND: [conversationWhere(viewerId, peerId), { id: messageId, deletedAt: null }] },
      select: { id: true, senderId: true, recipientId: true, createdAt: true, forwarded: true, attachment: { select: { id: true } } },
    });
    if (!row) return null;
    if (action === "read") {
      if (row.recipientId !== viewerId) return null;
      await db.chatMessage.updateMany({
        where: {
          senderId: peerId, recipientId: viewerId, readAt: null, deletedAt: null,
          OR: [{ createdAt: { lt: row.createdAt } }, { createdAt: row.createdAt, id: { lte: row.id } }],
        },
        data: { readAt: new Date() },
      });
      return { ok: true as const };
    }
    if ((action === "edit" || action === "delete") && row.senderId !== viewerId) return null;
    if (action === "edit") {
      if (row.forwarded || row.attachment) return null;
      await db.chatMessage.update({ where: { id: row.id }, data: { body: input.body, editedAt: new Date() } });
    } else if (action === "delete") {
      await db.chatReaction.deleteMany({ where: { messageId: row.id } });
      await db.chatAttachment.deleteMany({ where: { messageId: row.id } });
      // Keep a pagination/reply anchor but never retain the deleted text here.
      await db.chatMessage.update({ where: { id: row.id }, data: { body: "", deletedAt: new Date(), pinnedAt: null } });
    } else if (input.emoji === null) {
      await db.chatReaction.deleteMany({ where: { messageId: row.id, memberId: viewerId } });
    } else {
      await db.chatReaction.upsert({
        where: { messageId_memberId: { messageId: row.id, memberId: viewerId } },
        create: { messageId: row.id, memberId: viewerId, emoji: input.emoji },
        update: { emoji: input.emoji },
      });
    }
    return { ok: true as const };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
