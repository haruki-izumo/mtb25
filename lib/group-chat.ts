import { resolveGroupMentions } from "@/lib/chat-group-mentions";
import { attachmentSelect } from "@/lib/chat-attachment-select";
import { readChatPins } from "@/lib/chat-pin-data";
import { Prisma, type Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { chatIdSchema, changeMessageSchema, sendMessageSchema } from "@/lib/member-chat";

const roles: Role[] = ["MEMBER", "ADMIN"];
const ids = z.array(chatIdSchema).max(49).refine((value) => new Set(value).size === value.length);
const groupIdSchema = chatIdSchema;
const title = z.string().trim().min(1).max(80).refine((value) => !value.includes("\0"));
export const groupCreateSchema = z.object({ action: z.literal("create"), name: title, userIds: ids }).strict();
export const groupPostSchema = z.union([
  groupCreateSchema,
  sendMessageSchema.omit({ peerId: true }).extend({ groupId: groupIdSchema }),
]);
const { read, edit, delete: remove, react } = Object.fromEntries(
  changeMessageSchema.options.map((option) => [option.shape.action.value, option]),
) as {
  read: typeof changeMessageSchema.options[0]; edit: typeof changeMessageSchema.options[1];
  delete: typeof changeMessageSchema.options[2]; react: typeof changeMessageSchema.options[3];
};
const group = { groupId: groupIdSchema };
export const groupPatchSchema = z.discriminatedUnion("action", [
  read.omit({ peerId: true }).extend(group),
  edit.omit({ peerId: true }).extend(group),
  remove.omit({ peerId: true }).extend(group),
  react.omit({ peerId: true }).extend(group),
  z.object({ ...group, action: z.literal("invite"), userIds: ids }).strict(),
  z.object({ ...group, action: z.literal("leave") }).strict(),
]);

const repeatable = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead };
const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };
type ChatDB = Prisma.TransactionClient;
const member = { id: true, name: true } as const;
const orderBy = [{ createdAt: "desc" }, { id: "desc" }] satisfies Prisma.ChatMessageOrderByWithRelationInput[];
export const groupMessageSelect = {
  id: true, senderId: true, body: true, forwarded: true, pinnedAt: true, mentionedUserIds: true, createdAt: true, editedAt: true, deletedAt: true,
  sender: { select: { name: true } },
  replyTo: { select: { id: true, senderId: true, body: true, createdAt: true, deletedAt: true, sender: { select: { name: true } } } },
  attachment: { select: attachmentSelect },
  reactions: { select: { memberId: true, emoji: true }, orderBy: { memberId: "asc" } },
} satisfies Prisma.ChatMessageSelect;

export function summarizeGroupMessage(message: Prisma.ChatMessageGetPayload<{ select: typeof groupMessageSelect }>, joinedAt: Date) {
  const { sender, replyTo, ...row } = message;
  const quote = replyTo && replyTo.createdAt >= joinedAt ? {
    id: replyTo.id, senderId: replyTo.senderId, senderName: replyTo.sender.name,
    body: replyTo.body.slice(0, 140), deletedAt: replyTo.deletedAt,
  } : null;
  return { ...row, senderName: sender.name, readAt: null, replyTo: quote };
}

export async function membership(db: ChatDB, userId: string, groupId: string) {
  const viewer = await db.user.findFirst({
    where: { id: userId, role: { in: roles }, teamId: { not: null } },
    select: { teamId: true },
  });
  if (!viewer?.teamId) return null;
  return db.chatGroupMember.findFirst({
    where: { groupId, userId, group: { teamId: viewer.teamId } },
    select: {
      joinedAt: true, readCreatedAt: true, readMessageId: true,
      group: { select: { teamId: true, managerId: true } },
    },
  });
}

export function visibleTo(joinedAt: Date, groupId: string): Prisma.ChatMessageWhereInput {
  return { groupId, createdAt: { gte: joinedAt } };
}

export type GroupInboxEntry = {
  id: string; name: string; preview: string | null; latestAt: Date | null;
  latestFromMe: boolean | null; unread: number; mentionUnread: number; memberCount: number; canManage: boolean;
};

export function getGroupChatInbox(viewerId: string) {
  return prisma.$queryRaw<GroupInboxEntry[]>`
    SELECT g."id", g."name", latest.preview, latest."createdAt" AS "latestAt",
      latest."senderId" = v.id AS "latestFromMe", COALESCE(unread.total, 0)::int AS unread, COALESCE(unread.mentions, 0)::int AS "mentionUnread",
      COALESCE(members.total, 0)::int AS "memberCount", COALESCE(g."managerId" = v.id, false) AS "canManage"
    FROM "User" v
    JOIN "ChatGroupMember" access ON access."userId" = v.id
    JOIN "ChatGroup" g ON g.id = access."groupId" AND g."teamId" = v."teamId"
    LEFT JOIN LATERAL (
      SELECT LEFT(msg.body, 140) AS preview, msg."createdAt", msg."senderId"
      FROM "ChatMessage" msg
      WHERE msg."groupId" = g.id AND msg."deletedAt" IS NULL AND msg."createdAt" >= access."joinedAt"
      ORDER BY msg."createdAt" DESC, msg.id DESC LIMIT 1
    ) latest ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE v.id = ANY(msg."mentionedUserIds")) AS mentions FROM "ChatMessage" msg
      WHERE msg."groupId" = g.id AND msg."senderId" <> v.id AND msg."deletedAt" IS NULL AND msg."createdAt" >= access."joinedAt"
      AND (access."readCreatedAt" IS NULL OR (msg."createdAt", msg.id) > (access."readCreatedAt", access."readMessageId"))
    ) unread ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS total FROM "ChatGroupMember" m
      JOIN "User" u ON u.id = m."userId" AND u."teamId" = g."teamId" AND u."role" IN ('MEMBER', 'ADMIN')
      WHERE m."groupId" = g.id
    ) members ON true
    WHERE v.id = ${viewerId} AND v."role" IN ('MEMBER','ADMIN')
    ORDER BY COALESCE(latest."createdAt", access."joinedAt") DESC, g.id
  `;
}

async function areTeammates(db: ChatDB, teamId: string, userIds: string[]) {
  return userIds.length === await db.user.count({
    where: { id: { in: userIds }, teamId, role: { in: roles } },
  });
}

export async function createChatGroup(viewerId: string, input: z.infer<typeof groupCreateSchema>) {
  return prisma.$transaction(async (db) => {
    const viewer = await db.user.findFirst({
      where: { id: viewerId, role: { in: roles }, teamId: { not: null } }, select: { teamId: true },
    });
    if (!viewer?.teamId || input.userIds.length < 2 || input.userIds.includes(viewerId) ||
      !await areTeammates(db, viewer.teamId, input.userIds)) return null;
    return db.chatGroup.create({
      data: {
        name: input.name, teamId: viewer.teamId, managerId: viewerId,
        members: { createMany: { data: [viewerId, ...input.userIds].map((userId) => ({ userId })) } },
      },
      select: { id: true },
    });
  }, serializable);
}

export async function getGroupMembers(viewerId: string, groupId: string) {
  return prisma.$transaction(async (db) => {
    const access = await membership(db, viewerId, groupId);
    if (!access) return null;
    const rows = await db.chatGroupMember.findMany({
      where: { groupId, user: { teamId: access.group.teamId, role: { in: roles } } },
      select: { user: { select: member } },
      orderBy: [{ user: { name: "asc" } }, { userId: "asc" }],
      take: 50,
    });
    return { canManage: access.group.managerId === viewerId, members: rows.map((row) => row.user) };
  }, repeatable);
}

export async function getGroupChatHistory(viewerId: string, groupId: string, before?: string) {
  return prisma.$transaction(async (db) => {
    const access = await membership(db, viewerId, groupId);
    if (!access) return null;
    const base = visibleTo(access.joinedAt, groupId);
    const cursor = before ? await db.chatMessage.findFirst({
      where: { ...base, id: before }, select: { id: true, createdAt: true },
    }) : null;
    if (before && !cursor) return null;
    const rows = await db.chatMessage.findMany({
      where: cursor ? { ...base, OR: [
        { createdAt: { lt: cursor.createdAt, gte: access.joinedAt } },
        { createdAt: cursor.createdAt, id: { lt: cursor.id } },
      ] } : base,
      select: groupMessageSelect, orderBy, take: 51,
    });
    const page = rows.slice(0, 50);
    return {
      olderCursor: rows.length > 50 ? page[49].id : null,
      messages: page.reverse().map((row) => summarizeGroupMessage(row, access.joinedAt)),
      ...(before ? {} : { pins: await readChatPins(db, base) }),
      readMessageId: access.readMessageId,
      readCreatedAt: access.readCreatedAt,
    };
  }, repeatable);
}

export async function searchGroupChat(viewerId: string, groupId: string, term: string) {
  return prisma.$transaction(async (db) => {
    const access = await membership(db, viewerId, groupId);
    if (!access) return null;
    const literal = term.replace(/[\\%_]/g, "\\$&");
    const rows = await db.chatMessage.findMany({
      where: { ...visibleTo(access.joinedAt, groupId), deletedAt: null, body: { contains: literal, mode: "insensitive" } },
      select: { id: true, senderId: true, body: true, createdAt: true, sender: { select: { name: true } } },
      orderBy, take: 30,
    });
    return rows.map(({ sender, ...row }) => {
      const match = row.body.toLowerCase().indexOf(term.toLowerCase());
      const from = Math.max(0, match - 45);
      return { ...row, senderName: sender.name, body: (from ? "…" : "") + row.body.slice(from, from + 180) + (row.body.length > from + 180 ? "…" : "") };
    });
  }, repeatable);
}

export async function readForwardableGroupMessage(db: ChatDB, viewerId: string, groupId: string, id: string) {
  const access = await membership(db, viewerId, groupId);
  if (!access) return null;
  return db.chatMessage.findFirst({
    where: { ...visibleTo(access.joinedAt, groupId), id, deletedAt: null, attachment: { is: null } },
    select: { body: true },
  });
}

type GroupMessageInput = { groupId: string; body: string; replyToId?: string };

export async function sendGroupMessageInTransaction(db: ChatDB, viewerId: string, input: GroupMessageInput, forwarded = false) {
  const access = await membership(db, viewerId, input.groupId);
  if (!access) return null;
  if (input.replyToId && !await db.chatMessage.findFirst({
    where: { ...visibleTo(access.joinedAt, input.groupId), id: input.replyToId, deletedAt: null },
    select: { id: true },
  })) return null;
  const mentionedUserIds = forwarded ? [] : await resolveGroupMentions(db, input.groupId, access.group.teamId, viewerId, input.body);
  return summarizeGroupMessage(await db.chatMessage.create({
    data: { senderId: viewerId, groupId: input.groupId, body: input.body, replyToId: input.replyToId, forwarded, mentionedUserIds },
    select: groupMessageSelect,
  }), access.joinedAt);
}

export async function sendGroupChatMessage(viewerId: string, input: GroupMessageInput) {
  return prisma.$transaction((db) => sendGroupMessageInTransaction(db, viewerId, input), serializable);
}

export async function changeGroupChat(viewerId: string, input: z.infer<typeof groupPatchSchema>) {
  return prisma.$transaction(async (db) => {
    const access = await membership(db, viewerId, input.groupId);
    if (!access) return null;
    const { groupId, action } = input;
    if (action === "invite") {
      if (access.group.managerId !== viewerId || !input.userIds.length || !await areTeammates(db, access.group.teamId, input.userIds)) return null;
      const current = await db.chatGroupMember.findMany({ where: { groupId }, select: { userId: true } });
      const existing = new Set(current.map((entry) => entry.userId));
      const newMembers = input.userIds.filter((id) => !existing.has(id));
      if (existing.size + newMembers.length > 50) return null;
      await db.chatGroupMember.createMany({ data: newMembers.map((userId) => ({ groupId, userId })), skipDuplicates: true });
      return { ok: true as const };
    }
    const key = { groupId_userId: { groupId, userId: viewerId } };
    if (action === "leave") {
      if (access.group.managerId === viewerId) {
        const successor = await db.chatGroupMember.findFirst({
          where: { groupId, userId: { not: viewerId }, user: { teamId: access.group.teamId, role: { in: roles } } },
          orderBy: [{ joinedAt: "asc" }, { userId: "asc" }], select: { userId: true },
        });
        await db.chatGroup.update({ where: { id: groupId }, data: { managerId: successor?.userId ?? null } });
      }
      await db.chatGroupMember.delete({ where: key });
      return { ok: true as const };
    }
    const row = await db.chatMessage.findFirst({
      where: { ...visibleTo(access.joinedAt, groupId), id: input.messageId, deletedAt: null },
      select: { id: true, senderId: true, createdAt: true, forwarded: true, attachment: { select: { id: true } } },
    });
    if (!row) return null;
    if (action === "read") {
      if (!access.readCreatedAt || row.createdAt > access.readCreatedAt ||
        (row.createdAt.getTime() === access.readCreatedAt.getTime() && row.id > (access.readMessageId ?? ""))) {
        await db.chatGroupMember.update({ where: key, data: { readCreatedAt: row.createdAt, readMessageId: row.id } });
      }
    } else if (action === "edit" || action === "delete") {
      if (row.senderId !== viewerId || (action === "edit" && (row.forwarded || row.attachment))) return null;
      if (action === "edit") await db.chatMessage.update({ where: { id: row.id }, data: { body: input.body, editedAt: new Date(),
        mentionedUserIds: await resolveGroupMentions(db, groupId, access.group.teamId, viewerId, input.body, row.createdAt) } });
      else {
        await db.chatReaction.deleteMany({ where: { messageId: row.id } });
        await db.chatAttachment.deleteMany({ where: { messageId: row.id } });
        await db.chatMessage.update({ where: { id: row.id }, data: { body: "", deletedAt: new Date(), pinnedAt: null, mentionedUserIds: [] } });
      }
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
  }, serializable);
}
