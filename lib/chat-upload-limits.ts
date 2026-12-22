import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const CHAT_STORAGE_LIMITS = { owner: 100 * 1024 * 1024, team: 500 * 1024 * 1024 } as const;
export const CHAT_UPLOAD_READ_MS = 15_000;

async function lockTeam(db: Prisma.TransactionClient, namespace: string, teamId: string) {
  const key = namespace + ":" + teamId;
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 6810081))`;
}

export function lockChatStorageQuota(db: Prisma.TransactionClient, teamId: string) {
  return lockTeam(db, "chat-file-quota", teamId);
}

export async function admitChatUpload(userId: string, teamId: string, now = new Date()) {
  const token = randomUUID();
  const windowEnd = new Date(now.getTime() - 60_000);
  const leaseUntil = new Date(now.getTime() + 30_000);
  return prisma.$transaction(async db => {
    await lockTeam(db, "chat-upload-slot", teamId);
    if (await db.chatUploadAdmission.count({ where: { teamId, leaseUntil: { gt: now } } }) >= 4) return null;
    const rows = await db.$queryRaw<{ leaseToken: string }[]>`
      INSERT INTO "ChatUploadAdmission" ("userId", "teamId", "windowStartedAt", attempts, "leaseToken", "leaseUntil")
      VALUES (${userId}, ${teamId}, ${now}, 1, ${token}, ${leaseUntil})
      ON CONFLICT ("userId") DO UPDATE SET
        "teamId" = EXCLUDED."teamId",
        "windowStartedAt" = CASE WHEN "ChatUploadAdmission"."windowStartedAt" <= ${windowEnd}
          THEN EXCLUDED."windowStartedAt" ELSE "ChatUploadAdmission"."windowStartedAt" END,
        attempts = CASE WHEN "ChatUploadAdmission"."windowStartedAt" <= ${windowEnd}
          THEN 1 ELSE "ChatUploadAdmission".attempts + 1 END,
        "leaseToken" = EXCLUDED."leaseToken", "leaseUntil" = EXCLUDED."leaseUntil"
      WHERE ("ChatUploadAdmission"."leaseUntil" IS NULL OR "ChatUploadAdmission"."leaseUntil" <= ${now})
        AND ("ChatUploadAdmission"."windowStartedAt" <= ${windowEnd} OR "ChatUploadAdmission".attempts < 6)
      RETURNING "leaseToken"
    `;
    return rows[0]?.leaseToken ?? null;
  }, { isolationLevel: "ReadCommitted", maxWait: 1500, timeout: 3500 });
}

export async function releaseChatUpload(userId: string, token: string) {
  await prisma.chatUploadAdmission.updateMany({ where: { userId, leaseToken: token }, data: { leaseToken: null, leaseUntil: null } });
}

export async function fitsChatStorageQuota(db: Prisma.TransactionClient, ownerId: string, teamId: string, size: number,
  limits: { owner: number; team: number } = CHAT_STORAGE_LIMITS) {
  const [stored] = await db.$queryRaw<{ team: bigint; owner: bigint }[]>`
    SELECT
      COALESCE((SELECT SUM(a."sizeBytes") FROM "ChatAttachment" a WHERE a."storageTeamId" = ${teamId}), 0)::bigint AS team,
      COALESCE((SELECT SUM(a."sizeBytes") FROM "ChatAttachment" a
        JOIN "ChatMessage" m ON m.id = a."messageId" WHERE m."senderId" = ${ownerId}), 0)::bigint AS owner
  `;
  return !!stored && stored.team + BigInt(size) <= BigInt(limits.team) && stored.owner + BigInt(size) <= BigInt(limits.owner);
}
