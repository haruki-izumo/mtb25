import { readFile, unlink } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";

/**
 * Files are stored in Postgres (StoredFile) and served by
 * app/files/[id]/[name]/route.ts. The server disk (public/uploads) is wiped on
 * every Render deploy/restart, so it can't hold user files.
 */
export const FILE_URL_PREFIX = "/files/";

/** Legacy URLs written to public/uploads before StoredFile existed. */
const LEGACY_PREFIX = "/uploads/";

function safeFileName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120) || "file";
}

export async function saveStoredFile(params: {
  fileName: string;
  contentType?: string | null;
  data: Buffer;
}): Promise<string> {
  const fileName = safeFileName(params.fileName);
  const row = await prisma.storedFile.create({
    data: {
      fileName,
      contentType: params.contentType || "application/octet-stream",
      size: params.data.length,
      data: new Uint8Array(params.data),
    },
    select: { id: true },
  });
  return `${FILE_URL_PREFIX}${row.id}/${encodeURIComponent(fileName)}`;
}

/** Stored-file id from a `/files/<id>/<name>` URL, else null. */
export function storedFileIdFromUrl(url: string | null | undefined) {
  if (!url || !url.startsWith(FILE_URL_PREFIX)) return null;
  const id = url.slice(FILE_URL_PREFIX.length).split("/")[0];
  return id || null;
}

/** True for URLs this app serves itself (new DB files or legacy uploads). */
export function isInternalFileUrl(url: string | null | undefined) {
  return !!url && (url.startsWith(FILE_URL_PREFIX) || url.startsWith(LEGACY_PREFIX));
}

export async function readStoredFileByUrl(
  url: string | null | undefined,
): Promise<{ fileName: string; contentType: string; data: Buffer } | null> {
  const id = storedFileIdFromUrl(url);
  if (id) {
    const row = await prisma.storedFile.findUnique({ where: { id } });
    if (!row) return null;
    return {
      fileName: row.fileName,
      contentType: row.contentType,
      data: Buffer.from(row.data),
    };
  }
  if (url && url.startsWith(LEGACY_PREFIX)) {
    try {
      const full = path.join(process.cwd(), "public", url.replace(/^\//, ""));
      return {
        fileName: path.basename(full),
        contentType: "application/pdf",
        data: await readFile(full),
      };
    } catch {
      return null; // legacy file was wiped by a deploy
    }
  }
  return null;
}

/** Best-effort delete; missing files are fine. */
export async function deleteStoredFileByUrl(url: string | null | undefined) {
  const id = storedFileIdFromUrl(url);
  if (id) {
    await prisma.storedFile.deleteMany({ where: { id } });
    return;
  }
  if (url && url.startsWith(LEGACY_PREFIX)) {
    try {
      await unlink(path.join(process.cwd(), "public", url.replace(/^\//, "")));
    } catch {
      /* already gone */
    }
  }
}
