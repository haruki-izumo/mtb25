import { auth } from "@/lib/auth";
import { readAuthorizedStoredFile } from "@/lib/file-storage";

const INLINE_TYPES = new Set(["application/pdf", "text/plain", "image/png", "image/jpeg", "image/gif", "image/webp"]);
const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export async function GET(_req: Request, ctx: { params: Promise<{ id: string; name: string }> }) {
  const user = (await auth())?.user;
  if (!user?.id) return new Response("Unauthorized", { status: 401, headers: privateHeaders });
  const { id } = await ctx.params;
  const file = await readAuthorizedStoredFile(id, { id: user.id, role: user.role });
  if (!file) return new Response("File not found", { status: 404, headers: privateHeaders });

  const inline = INLINE_TYPES.has(file.contentType);
  return new Response(new Uint8Array(file.data), {
    headers: {
      ...privateHeaders,
      "Content-Type": inline ? file.contentType : "application/octet-stream",
      "Content-Length": String(file.data.byteLength),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    },
  });
}
