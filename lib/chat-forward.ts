import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { chatIdSchema, readForwardableDirectMessage, sendDirectMessageInTransaction } from "@/lib/member-chat";
import { readForwardableGroupMessage, sendGroupMessageInTransaction } from "@/lib/group-chat";

const conversation = z.object({ kind: z.enum(["direct", "group"]), id: chatIdSchema }).strict();
export const forwardMessageSchema = z.object({
  action: z.literal("forward"),
  messageId: chatIdSchema,
  from: conversation,
  to: conversation,
  expectedBody: z.string().min(1).max(4000).refine((value) => !value.includes("\0")),
}).strict().refine(({ from, to }) => from.kind !== to.kind || from.id !== to.id);

type ForwardInput = z.infer<typeof forwardMessageSchema>;

export async function forwardChatMessage(viewerId: string, { from, to, messageId, expectedBody }: ForwardInput) {
  return prisma.$transaction(async (db) => {
    const original = from.kind === "group" ? await readForwardableGroupMessage(db, viewerId, from.id, messageId)
      : await readForwardableDirectMessage(db, viewerId, from.id, messageId);
    if (!original?.body || original.body !== expectedBody) return null;

    // Share an independent copy of the exact reviewed text. Never leak the
    // original author, conversation, reply, reactions, or message ID.
    return to.kind === "group" ? sendGroupMessageInTransaction(db, viewerId, { groupId: to.id, body: original.body }, true)
      : sendDirectMessageInTransaction(db, viewerId, { peerId: to.id, body: original.body }, true);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
