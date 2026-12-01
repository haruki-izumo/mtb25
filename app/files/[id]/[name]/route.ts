import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const INLINE_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

/** Serves a StoredFile to signed-in users: /files/<id>/<name>. */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string; name: string }> },
) {
  const session = await auth();
  if (!session?.user?.id) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { id } = await ctx.params;
  const file = await prisma.storedFile.findUnique({ where: { id } });
  if (!file) {
    return new Response("File not found", { status: 404 });
  }

  // Only open known-safe types in the tab; anything else (HTML, SVG…) downloads
  // so an uploaded file can't run script on this origin.
  const inline = INLINE_TYPES.has(file.contentType);
  return new Response(new Uint8Array(file.data), {
    headers: {
      "Content-Type": inline ? file.contentType : "application/octet-stream",
      "Content-Length": String(file.size),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
