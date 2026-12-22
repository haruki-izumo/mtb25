import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { prisma } from "@/lib/prisma";

const WINDOW = 10 * 60 * 1000;
export const LOGIN_RETRY_SECONDS = WINDOW / 1000;

export function normalizeLoginIdentity(value: string) { return value.trim().toLowerCase(); }

function privateKey(kind: string, value: string) {
  const key = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || process.env.EXTENSION_JWT_SECRET;
  if (!key && process.env.NODE_ENV === "production") throw new Error("Login throttling is not configured");
  return kind + ":" + createHmac("sha256", key || "local-dev-login-throttle").update(value).digest("hex");
}

export function trustedLoginIp(headers: Headers, trustedProxyHeader = process.env.LOGIN_TRUSTED_CLIENT_IP_HEADER) {
  // Enable only for a trusted ingress that strips and replaces this header with
  // a single verified address. Do not trust a client-supplied forwarding chain.
  if (!trustedProxyHeader) return null;
  const value = headers.get(trustedProxyHeader)?.trim();
  return value && isIP(value) ? value : null;
}

export async function consumeLoginAttempt(identity: string, headers: Headers, now = new Date()) {
  const account = normalizeLoginIdentity(identity);
  const ip = trustedLoginIp(headers);
  const at = now;
  const expires = new Date(now.getTime() + WINDOW);
  const origin = ip ? privateKey("ip", ip) : "global";
  const nonAccountLimit = ip ? 60 : 300;
  return prisma.$transaction(async (db) => {
    const [gate] = await db.$queryRaw<{ attempts: number }[]>`
      INSERT INTO "LoginThrottle" ("key", attempts, "expiresAt")
      VALUES (${origin}, 1, ${expires})
      ON CONFLICT ("key") DO UPDATE SET
        attempts = CASE WHEN "LoginThrottle"."expiresAt" <= ${at} THEN 1 ELSE "LoginThrottle".attempts + 1 END,
        "expiresAt" = CASE WHEN "LoginThrottle"."expiresAt" <= ${at} THEN EXCLUDED."expiresAt" ELSE "LoginThrottle"."expiresAt" END
      WHERE "LoginThrottle"."expiresAt" <= ${at} OR "LoginThrottle".attempts < ${nonAccountLimit}
      RETURNING attempts
    `;
    if (!gate) return false;
    // Keep rows small even if attempted account names are never valid users.
    if (gate.attempts % 20 === 0) {
      await db.$executeRaw`DELETE FROM "LoginThrottle" WHERE "key" IN (
        SELECT "key" FROM "LoginThrottle" WHERE "expiresAt" <= ${at} LIMIT 500
      )`;
    }
    const [attempt] = await db.$queryRaw<{ attempts: number }[]>`
      INSERT INTO "LoginThrottle" ("key", attempts, "expiresAt")
      VALUES (${privateKey("account", account)}, 1, ${expires})
      ON CONFLICT ("key") DO UPDATE SET
        attempts = CASE WHEN "LoginThrottle"."expiresAt" <= ${at} THEN 1 ELSE "LoginThrottle".attempts + 1 END,
        "expiresAt" = CASE WHEN "LoginThrottle"."expiresAt" <= ${at} THEN EXCLUDED."expiresAt" ELSE "LoginThrottle"."expiresAt" END
      WHERE "LoginThrottle"."expiresAt" <= ${at} OR "LoginThrottle".attempts < 10
      RETURNING attempts
    `;
    return !!attempt;
  }, { isolationLevel: "ReadCommitted", maxWait: 1200, timeout: 3000 });
}
