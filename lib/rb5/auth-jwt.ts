import { createHash, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { Role } from "@prisma/client";
import { readSessionVersion } from "@/lib/session-version";
import { prisma } from "@/lib/prisma";

export type ExtensionJwtUser = {
  uid: string;
  email: string;
  name: string;
  role: Role;
  sessionVersion: number;
};

export type ExtensionPublicUser = {
  id: string;
  email: string;
  name: string;
  avatar: string;
  role: "admin" | "bidder";
  superAdmin: boolean;
  roleTags: string[];
  extensionEnabled: boolean;
};

const extensionUserSelect = { id: true, email: true, name: true, role: true, sessionVersion: true } as const;

function jwtSecret(): string {
  const production = process.env.NODE_ENV === "production";
  const configured = [process.env.EXTENSION_JWT_SECRET, process.env.AUTH_SECRET, process.env.NEXTAUTH_SECRET]
    .find((value): value is string => !!value?.trim() && (!production ||
      (value.trim().length >= 24 && value.trim() !== "replace-with-a-long-random-string")));
  if (configured !== undefined) return configured;
  if (!production) return "dev-extension-secret";
  throw Object.assign(new Error("Extension sign-in is unavailable."), { status: 503 });
}

export function toPublicUser(user: {
  id: string;
  email: string;
  name: string;
  role: Role;
}): ExtensionPublicUser {
  const superAdmin = user.role === "ADMIN";
  const clientRole = user.role === "ADMIN" ? "admin" : "bidder";
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatar: "",
    role: clientRole,
    superAdmin,
    roleTags: clientRole === "admin" ? ["admin"] : ["bidder"],
    extensionEnabled: process.env.EXTENSION_ENABLED !== "false",
  };
}

export function signExtensionToken(user: ExtensionJwtUser) {
  return jwt.sign(
    {
      uid: user.uid,
      email: user.email,
      name: user.name,
      role: user.role,
      sessionVersion: user.sessionVersion,
    },
    jwtSecret(),
    { expiresIn: "30d", algorithm: "HS256", jwtid: randomUUID() },
  );
}

export function verifyExtensionToken(token: string): { uid: string; sessionVersion: number; exp: number } | null {
  const key = jwtSecret();
  try {
    const payload = jwt.verify(token, key, { algorithms: ["HS256"] });
    if (typeof payload !== "object" || !payload || typeof payload.uid !== "string" || !payload.uid ||
      !Number.isSafeInteger(payload.exp) || typeof payload.exp !== "number") return null;
    const version = readSessionVersion(payload.sessionVersion);
    return version === null ? null : { uid: payload.uid, sessionVersion: version, exp: payload.exp };
  } catch { return null; }
}

const tokenDigest = (token: string) => createHash("sha256").update(token).digest("hex");

export async function revokePresentedExtensionToken(request: Request) {
  const token = bearerToken(request);
  if (!token) return;
  const payload = verifyExtensionToken(token);
  if (!payload) return;
  await prisma.revokedExtensionToken.createMany({
    data: [{ digest: tokenDigest(token), expiresAt: new Date(payload.exp * 1000) }], skipDuplicates: true,
  });
  // Cleanup is optional for the requested revocation; entries age out at token expiry.
  await prisma.$executeRaw`DELETE FROM "RevokedExtensionToken" WHERE digest IN (
    SELECT digest FROM "RevokedExtensionToken" WHERE "expiresAt" <= NOW() LIMIT 100
  )`.catch(() => undefined);
}

export function bearerToken(req: Request) {
  // Prefer extension-specific header — Auth.js middleware can treat
  // Authorization: Bearer as its own session JWT and drop/break it.
  const custom = req.headers.get("x-bcd-token")?.trim();
  if (custom) return custom;

  const header = req.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1]?.trim() || null;
}

export async function requireExtensionUser(req: Request) {
  const token = bearerToken(req);
  if (!token) {
    const err = new Error("Unauthorized");
    (err as Error & { status: number }).status = 401;
    throw err;
  }
  const payload = verifyExtensionToken(token);
  if (!payload) {
    const err = new Error("Unauthorized");
    (err as Error & { status: number }).status = 401;
    throw err;
  }
  const [user, revoked] = await Promise.all([
    prisma.user.findUnique({ where: { id: payload.uid }, select: extensionUserSelect }),
    prisma.revokedExtensionToken.findUnique({ where: { digest: tokenDigest(token) }, select: { digest: true } }),
  ]);
  if (!user || revoked || user.sessionVersion !== payload.sessionVersion) {
    throw Object.assign(new Error("Unauthorized"), { status: 401 });
  }
  if (user.role !== "ADMIN" && user.role !== "MEMBER") {
    throw Object.assign(new Error("Interviewers cannot use the extension API"), { status: 403 });
  }
  return {
    uid: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    sessionVersion: user.sessionVersion,
  } satisfies ExtensionJwtUser;
}

export async function loginWithPassword(email: string, password: string) {
  jwtSecret();
  const normalized = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email: normalized }, select: { ...extensionUserSelect, passwordHash: true } });
  if (!user) return null;
  if (user.role !== "ADMIN" && user.role !== "MEMBER") return null;
  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return null;
  const jwtUser: ExtensionJwtUser = {
    uid: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    sessionVersion: user.sessionVersion,
  };
  return {
    token: signExtensionToken(jwtUser),
    user: toPublicUser(user),
  };
}
