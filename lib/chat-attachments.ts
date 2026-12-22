import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isEligiblePeer } from "@/lib/member-chat";
import { membership } from "@/lib/group-chat";
import { attachmentSelect } from "@/lib/chat-attachment-select";
import type { ChatAttachmentType } from "@/lib/chat-attachment-policy";

export type AttachmentTarget = { kind: "direct" | "group"; id: string };
const selection = {
  id: true, body: true, senderId: true, createdAt: true, readAt: true, editedAt: true, deletedAt: true, forwarded: true,
  sender: { select: { name: true } }, attachment: { select: attachmentSelect },
} satisfies Prisma.ChatMessageSelect;

async function mayUpload(db: Prisma.TransactionClient, viewerId: string, target: AttachmentTarget) {
  return target.kind === "group" ? !!await membership(db, viewerId, target.id) : isEligiblePeer(db, viewerId, target.id);
}

export function canUploadChatAttachment(viewerId: string, target: AttachmentTarget) {
  return prisma.$transaction((db) => mayUpload(db, viewerId, target), { isolationLevel: "RepeatableRead" });
}

export function storeChatAttachment(viewerId: string, target: AttachmentTarget, fileName: string, mimeType: ChatAttachmentType, contents: Uint8Array<ArrayBuffer>) {
  return prisma.$transaction(async (db) => {
    if (!await mayUpload(db, viewerId, target)) return { status: "unavailable" as const };
    const count = await db.chatMessage.count({ where: {
      senderId: viewerId, createdAt: { gte: new Date(Date.now() - 60_000) }, attachment: { isNot: null },
    } });
    if (count >= 6) return { status: "limited" as const };
    const { sender, ...message } = await db.chatMessage.create({
      data: { senderId: viewerId, ...(target.kind === "group" ? { groupId: target.id } : { recipientId: target.id }),
        body: fileName, attachment: { create: { fileName, mimeType, sizeBytes: contents.byteLength, contents } } },
      select: selection,
    });
    return { status: "sent" as const, message: { ...message, senderName: sender.name, replyTo: null, reactions: [] } };
  }, { isolationLevel: "Serializable" });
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
