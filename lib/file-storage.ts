import type { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { profileAccessWhere } from "@/lib/access";

export const FILE_URL_PREFIX = "/files/";
type Scope = { kind: "pending"; uploaderId: string } |
  { kind: "profile" | "application" | "project"; id: string; uploaderId: string };
type Actor = { id: string; role: Role };
type FileDB = Pick<Prisma.TransactionClient, "storedFile" | "profile" | "application" | "interviewProcess" | "projectAttachment">;
const internalPath = /^\/files\/([a-zA-Z0-9_-]{1,128})\/[^/?#\\\u0000-\u0020]{1,300}$/u;

export function storedFileIdFromUrl(url: string | null | undefined) {
  return typeof url === "string" ? internalPath.exec(url)?.[1] ?? null : null;
}

function safeFileName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120) || "file";
}

export function validNewResumeUrl(value: string) {
  if (storedFileIdFromUrl(value)) return true;
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}

export async function saveStoredFile(params: {
  fileName: string;
  contentType?: string | null;
  data: Buffer;
  scope: Scope;
}, db: Pick<FileDB, "storedFile"> = prisma): Promise<string> {
  const fileName = safeFileName(params.fileName);
  const row = await db.storedFile.create({
    data: {
      fileName, contentType: params.contentType || "application/octet-stream",
      size: params.data.length, data: new Uint8Array(params.data),
      scope: params.scope.kind,
      scopeId: params.scope.kind === "pending" ? null : params.scope.id,
      uploaderId: params.scope.uploaderId,
    },
    select: { id: true },
  });
  return `${FILE_URL_PREFIX}${row.id}/${encodeURIComponent(fileName)}`;
}

/** Call inside the same transaction as the interview update, after authorizing the profile write. */
export async function claimResumeForProfile(db: Pick<FileDB, "storedFile">, url: string, uploaderId: string, profileId: string) {
  const id = storedFileIdFromUrl(url);
  if (!id) return validNewResumeUrl(url);
  const row = await db.storedFile.findUnique({ where: { id }, select: { scope: true, scopeId: true, uploaderId: true } });
  if (!row) return false;
  if (row.scope === "profile") return row.scopeId === profileId;
  if (row.scope !== "pending" || row.uploaderId !== uploaderId) return false;
  return (await db.storedFile.updateMany({
    where: { id, scope: "pending", uploaderId },
    data: { scope: "profile", scopeId: profileId },
  })).count === 1;
}

const metadata = { id: true, scope: true, scopeId: true, uploaderId: true } as const;
type FileMeta = Prisma.StoredFileGetPayload<{ select: typeof metadata }>;
const payload = { fileName: true, contentType: true, data: true } as const;

async function allowedFile(db: FileDB, file: FileMeta, actor: Actor) {
  if (file.scope === "pending") return actor.role !== "INTERVIEWER" && file.uploaderId === actor.id;
  const target = file.scopeId;
  if (!target) return false;
  const ref = { startsWith: `/files/${file.id}/` };
  const allowedProfile = profileAccessWhere(actor.id, actor.role);
  if (file.scope === "profile") {
    return !!await db.profile.findFirst({
      where: { id: target, ...allowedProfile,
        OR: [{ resumeFileUrl: ref }, { processes: { some: { resumeFileUrl: ref } } }] },
      select: { id: true },
    });
  }
  if (file.scope === "application") {
    return !!await db.application.findFirst({
      where: { id: target, ...(allowedProfile ? { profile: allowedProfile } : {}),
        OR: [{ resumePdfUrl: ref }, { coverPdfUrl: ref }] },
      select: { id: true },
    });
  }
  if (file.scope === "project") {
    // Match the existing shared Projects workspace policy, never interviewer access.
    return actor.role !== "INTERVIEWER" && !!await db.projectAttachment.findFirst({
      where: { projectId: target, url: ref }, select: { id: true },
    });
  }
  return false;
}

export async function readAuthorizedStoredFile(id: string, actor: Actor) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return null;
  return prisma.$transaction(async (db) => {
    const file = await db.storedFile.findUnique({ where: { id }, select: metadata });
    if (!file || !await allowedFile(db, file, actor)) return null;
    return db.storedFile.findUnique({ where: { id }, select: payload });
  }, { isolationLevel: "RepeatableRead" });
}

/** Extension files inherit both the owner and live profile permission of the application. */
export async function readApplicationStoredFile(url: string | null | undefined, applicationId: string, actor: Actor) {
  const id = storedFileIdFromUrl(url);
  if (!id || actor.role === "INTERVIEWER") return null;
  return prisma.$transaction(async (db) => {
    const file = await db.storedFile.findFirst({ where: { id, scope: "application", scopeId: applicationId }, select: metadata });
    if (!file) return null;
    const profile = profileAccessWhere(actor.id, actor.role);
    const ref = { startsWith: `/files/${file.id}/` };
    const allowed = await db.application.findFirst({
      where: { id: applicationId, ...(actor.role === "ADMIN" ? {} : { ownerId: actor.id }),
        ...(profile ? { profile } : {}), OR: [{ resumePdfUrl: ref }, { coverPdfUrl: ref }] },
      select: { id: true },
    });
    return allowed ? db.storedFile.findUnique({ where: { id }, select: payload }) : null;
  }, { isolationLevel: "RepeatableRead" });
}
