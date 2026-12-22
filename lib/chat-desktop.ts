import { Prisma } from "@prisma/client";
import { z } from "zod";
import webPush from "web-push";
import { prisma } from "@/lib/prisma";
import { chatIdSchema } from "@/lib/member-chat";

// Only recognized Chrome/Edge Web Push services may receive requests. User
// input must never make this route connect to arbitrary or internal origins.
export function isBrowserPushEndpoint(value: string) {
  try {
    if (!/^[\x21-\x7e]+$/.test(value) || value.includes("\\")) return false;
    const endpoint = new URL(value);
    if (endpoint.protocol !== "https:" || endpoint.port || endpoint.username ||
        endpoint.password || endpoint.hash) return false;
    if (endpoint.hostname === "fcm.googleapis.com") {
      return /^\/(?:fcm\/send|wp)\/[^/]+$/.test(endpoint.pathname);
    }
    return /^(?:[a-z0-9-]+\.)*notify\.windows\.com$/.test(endpoint.hostname) &&
      /^\/(?:w|webpush)(?:\/|$)/.test(endpoint.pathname);
  } catch {
    return false;
  }
}
function bytes(value: string, count: number) {
  return /^[\w-]+$/.test(value) && Buffer.from(value, "base64url").length === count &&
    Buffer.from(value, "base64url").toString("base64url") === value;
}
const endpointSchema = z.string().max(2048).refine(isBrowserPushEndpoint);
export const desktopRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("subscribe"), endpoint: endpointSchema,
    keys: z.object({ p256dh: z.string().max(100).refine((value) => bytes(value, 65) && Buffer.from(value, "base64url")[0] === 4),
      auth: z.string().max(40).refine((value) => bytes(value, 16)) }).strict() }).strict(),
  z.object({ action: z.literal("unsubscribe"), endpoint: endpointSchema }).strict(),
  z.object({ action: z.literal("check"), endpoint: endpointSchema }).strict(),
  z.object({ action: z.literal("state"), endpoint: endpointSchema, registrationId: chatIdSchema }).strict(),
]);
export type DesktopRequest = z.infer<typeof desktopRequestSchema>;

function vapidConfig() {
  const subject = process.env.MTB25_PUSH_SUBJECT ?? "";
  const publicKey = process.env.MTB25_PUSH_PUBLIC_KEY ?? "";
  const privateKey = process.env.MTB25_PUSH_PRIVATE_KEY ?? "";
  if (!/^mailto:[^\s@]+@[^\s@]+$/.test(subject) || !bytes(publicKey, 65) ||
    !bytes(privateKey, 32) || Buffer.from(publicKey, "base64url")[0] !== 4) return null;
  return { subject, publicKey, privateKey };
}
export function desktopPublicKey() {
  return vapidConfig()?.publicKey ?? null;
}

type DB = Pick<Prisma.TransactionClient, "user" | "chatPushSubscription">;
export async function registerDesktop(userId: string, input: Extract<DesktopRequest, { action: "subscribe" }>) {
  return prisma.$transaction(async (db) => {
    const user = await db.user.findFirst({
      where: { id: userId, teamId: { not: null }, role: { in: ["ADMIN", "MEMBER"] } }, select: { id: true },
    });
    if (!user) return false;
    const existing = await db.chatPushSubscription.findUnique({ where: { endpoint: input.endpoint } });
    if (existing && existing.userId !== userId) {
      // Moving a device to a different signed-in account requires possession
      // of the current push keys, not just knowledge of its delivery URL.
      if (existing.auth !== input.keys.auth || existing.p256dh !== input.keys.p256dh) return false;
    }
    if (existing?.userId !== userId && await db.chatPushSubscription.count({ where: { userId } }) >= 5) return false;
    const data = { userId, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth };
    // Rotate the internal registration ID on ownership changes so old pushes
    // queued for an account cannot be shown under a different account.
    if (existing && existing.userId !== userId) await db.chatPushSubscription.delete({ where: { id: existing.id } });
    await db.chatPushSubscription.upsert({ where: { endpoint: input.endpoint }, create: data, update: data });
    return true;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
export async function unregisterDesktop(userId: string, endpoint: string) {
  await prisma.chatPushSubscription.deleteMany({ where: { userId, endpoint } });
}
export async function desktopRegistration(userId: string, endpoint: string, registrationId?: string, db: DB = prisma) {
  return !!await db.chatPushSubscription.findFirst({
    where: { id: registrationId, endpoint, userId, user: { teamId: { not: null }, role: { in: ["ADMIN", "MEMBER"] } } },
    select: { id: true },
  });
}

export async function countDesktopUnread(userId: string) {
  const [result] = await prisma.$queryRaw<{ total: number }[]>`
    SELECT ((
      SELECT COUNT(*) FROM "ChatMessage" msg
        JOIN "User" sender ON sender.id = msg."senderId" AND sender."teamId" = viewer."teamId"
          AND sender.role IN ('ADMIN','MEMBER')
        WHERE msg."recipientId" = viewer.id AND msg."readAt" IS NULL AND msg."deletedAt" IS NULL
    ) + (
      SELECT COUNT(*) FROM "ChatGroupMember" member
        JOIN "ChatGroup" g ON g.id = member."groupId" AND g."teamId" = viewer."teamId"
        JOIN "ChatMessage" msg ON msg."groupId" = g.id AND msg."senderId" <> viewer.id
        WHERE member."userId" = viewer.id AND msg."deletedAt" IS NULL AND msg."createdAt" >= member."joinedAt"
          AND (member."readCreatedAt" IS NULL OR (msg."createdAt", msg.id) > (member."readCreatedAt", member."readMessageId"))
    ))::int AS total
    FROM "User" viewer WHERE viewer.id = ${userId} AND viewer.role IN ('ADMIN','MEMBER')
      AND viewer."teamId" IS NOT NULL
  `;
  return result?.total ?? 0;
}

type Target = { id: string; endpoint: string; p256dh: string; auth: string };
export async function pushTargets(messageId: string) {
  return prisma.$queryRaw<Target[]>`
    SELECT sub.id, sub.endpoint, sub.p256dh, sub.auth
    FROM "ChatMessage" msg
    JOIN "User" sender ON sender.id = msg."senderId" AND sender.role IN ('ADMIN','MEMBER')
    LEFT JOIN "ChatGroup" g ON g.id = msg."groupId" AND g."teamId" = sender."teamId"
    LEFT JOIN "ChatGroupMember" member ON member."groupId" = g.id AND member."joinedAt" <= msg."createdAt"
    JOIN "User" target ON target.id = COALESCE(msg."recipientId", member."userId")
      AND target.id <> sender.id AND target."teamId" = sender."teamId" AND target.role IN ('ADMIN','MEMBER')
    JOIN "ChatPushSubscription" sub ON sub."userId" = target.id
    WHERE msg.id = ${messageId} AND msg."deletedAt" IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM "ChatConversationMute" mute
        WHERE mute."userId" = target.id AND mute."teamId" = target."teamId"
          AND mute.kind = CASE WHEN msg."groupId" IS NULL THEN 'direct' ELSE 'group' END
          AND mute."conversationId" = COALESCE(msg."groupId", msg."senderId")
      )
  `;
}

// Run after the chat response. Delivery is best effort, and no notification
// request can delay or roll back the committed message.
export async function sendChatDesktopPush(messageId: string) {
  const vapidDetails = vapidConfig();
  if (!vapidDetails) return;
  try {
    const targets = await pushTargets(messageId);
    for (let index = 0; index < targets.length; index += 24) {
      await Promise.allSettled(targets.slice(index, index + 24).map(async (target) => {
        if (!isBrowserPushEndpoint(target.endpoint)) return;
        try {
          await webPush.sendNotification(
            { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
            JSON.stringify({ type: "chat", registrationId: target.id }),
            { vapidDetails, TTL: 120, timeout: 3500, urgency: "normal", topic: "mtb25-chat" },
          );
        } catch (error) {
          const status = (error as { statusCode?: number } | null)?.statusCode;
          if (status === 404 || status === 410) {
            await prisma.chatPushSubscription.deleteMany({ where: {
              id: target.id, endpoint: target.endpoint, auth: target.auth, p256dh: target.p256dh,
            } });
          }
          // Endpoints and keys must not be logged, even on provider errors.
        }
      }));
    }
  } catch {
    console.warn("mtb25.chat_push_dispatch_failed");
  }
}
