import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isEligiblePeer } from "@/lib/member-chat";
import { membership } from "@/lib/group-chat";
import { attachmentSelect } from "@/lib/chat-attachment-select";
import { fitsChatStorageQuota, lockChatStorageQuota } from "@/lib/chat-upload-limits";
import type { ChatAttachmentType } from "@/lib/chat-attachment-policy";

export type AttachmentTarget = { kind: "direct" | "group"; id: string };
const selection = {
  id: true, body: true, senderId: true, createdAt: true, readAt: true, editedAt: true, deletedAt: true, forwarded: true,
  sender: { select: { name: true } }, attachment: { select: attachmentSelect },
} satisfies Prisma.ChatMessageSelect;

async function attachmentUploadTeam(db: Prisma.TransactionClient, viewerId: string, target: AttachmentTarget) {
  if (target.kind === "group") return (await membership(db, viewerId, target.id))?.group.teamId ?? null;
  if (!await isEligiblePeer(db, viewerId, target.id)) return null;
  return (await db.user.findUnique({ where: { id: viewerId }, select: { teamId: true } }))?.teamId ?? null;
}

export function chatAttachmentUploadTeam(viewerId: string, target: AttachmentTarget) {
  return prisma.$transaction((db) => attachmentUploadTeam(db, viewerId, target), { isolationLevel: "RepeatableRead" });
}

export function storeChatAttachment(viewerId: string, target: AttachmentTarget, fileName: string, mimeType: ChatAttachmentType, contents: Uint8Array<ArrayBuffer>, admittedTeam?: string) {
  return prisma.$transaction(async (db) => {
    const teamId = await attachmentUploadTeam(db, viewerId, target);
    if (!teamId || (admittedTeam && admittedTeam !== teamId)) return { status: "unavailable" as const };
    await lockChatStorageQuota(db, teamId);
    if (!await fitsChatStorageQuota(db, viewerId, teamId, contents.byteLength)) return { status: "quota" as const };
    if (await attachmentUploadTeam(db, viewerId, target) !== teamId) return { status: "unavailable" as const };
    const { sender, ...message } = await db.chatMessage.create({
      data: { senderId: viewerId, ...(target.kind === "group" ? { groupId: target.id } : { recipientId: target.id }),
        body: fileName, attachment: { create: { fileName, mimeType, sizeBytes: contents.byteLength, contents, storageTeamId: teamId } } },
      select: selection,
    });
    return { status: "sent" as const, message: { ...message, senderName: sender.name, replyTo: null, reactions: [] } };
  }, { isolationLevel: "ReadCommitted", maxWait: 1500, timeout: 5000 });
}

export function getPrivateChatAttachment(viewerId: string, id: string) {
  return prisma.$transaction(async (db) => {
    const row = await db.chatAttachment.findFirst({ where: { id, message: { deletedAt: null } }, select: {
      message: { select: { senderId: true, recipientId: true, groupId: true, createdAt: true } },
    } });
    if (!row) return null;
    const message = row.message;
    if (message.groupId) {
      const access = await membership(db, viewerId, message.groupId);
      if (!access || message.createdAt < access.joinedAt) return null;
    } else {
      const peer = message.senderId === viewerId ? message.recipientId : message.recipientId === viewerId ? message.senderId : null;
      if (!peer || !await isEligiblePeer(db, viewerId, peer)) return null;
    }
    return db.chatAttachment.findUnique({ where: { id }, select: { ...attachmentSelect, contents: true } });
  }, { isolationLevel: "RepeatableRead" });
}
