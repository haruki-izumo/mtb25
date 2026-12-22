import { after } from "next/server";
import { auth } from "@/lib/auth";
import { desktopPublicKey, sendChatDesktopPush } from "@/lib/chat-desktop";
import { canUseMemberChat, chatIdSchema } from "@/lib/member-chat";
import { chatAttachmentUploadTeam, getPrivateChatAttachment, storeChatAttachment } from "@/lib/chat-attachments";
import { cleanChatAttachmentName, detectChatAttachmentType, MAX_CHAT_ATTACHMENT_BYTES } from "@/lib/chat-attachment-policy";
import { admitChatUpload, releaseChatUpload, CHAT_UPLOAD_READ_MS } from "@/lib/chat-upload-limits";
import { readChatUploadBytes } from "@/lib/chat-request";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" };
const json = (error: string, status: number) => Response.json({ error }, { status, headers });

export async function GET(request: Request) {
  const user = (await auth())?.user;
  if (!user?.id) return json("Sign in to view this attachment.", 401);
  if (!canUseMemberChat(user.role)) return json("Chat is for team members.", 403);
  const query = new URL(request.url).searchParams;
  const id = chatIdSchema.safeParse(query.get("id"));
  if (!id.success) return json("Attachment not found.", 404);
  const file = await getPrivateChatAttachment(user.id, id.data);
  if (!file) return json("Attachment not found.", 404);
  const type = detectChatAttachmentType(file.contents);
  if (type !== file.mimeType) return json("Attachment not found.", 404);
  const preview = type !== "application/pdf" && query.get("preview") === "1";
  return new Response(new Uint8Array(file.contents), { headers: {
    ...headers, "Content-Type": type, "Content-Length": String(file.sizeBytes),
    "Content-Disposition": `${preview ? "inline" : "attachment"}; filename="${cleanChatAttachmentName(file.fileName, type)}"`,
    "Content-Security-Policy": "sandbox; default-src 'none'",
  } });
}

export async function POST(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  if (request.headers.get("x-member-chat") !== "1" || !/^multipart\/form-data\s*;/i.test(type)) return json("Invalid attachment request.", 403);
  const user = (await auth())?.user;
  if (!user?.id) return json("Sign in to send an attachment.", 401);
  if (!canUseMemberChat(user.role)) return json("Chat is for team members.", 403);
  const query = new URL(request.url).searchParams;
  const peerId = query.get("peerId"), groupId = query.get("groupId");
  const targetId = chatIdSchema.safeParse(groupId ?? peerId);
  if (!targetId.success || (groupId !== null && peerId !== null)) return json("Choose one conversation.", 400);
  const target = { kind: groupId === null ? "direct" as const : "group" as const, id: targetId.data };
  const limit = MAX_CHAT_ATTACHMENT_BYTES + 16 * 1024;
  if (Number(request.headers.get("content-length")) > limit) return json("Attachments must be 5 MB or less.", 413);
  let lease: string | null = null;
  try {
    const teamId = await chatAttachmentUploadTeam(user.id, target);
    if (!teamId) return json("This conversation is unavailable.", 404);
    lease = await admitChatUpload(user.id, teamId);
    if (!lease) return Response.json({ error: "Too many attachments. Wait a minute and try again." }, {
      status: 429, headers: { ...headers, "Retry-After": "60" },
    });
    const upload = await readChatUploadBytes(request, limit, CHAT_UPLOAD_READ_MS);
    if (upload.status === "large") return json("Attachments must be 5 MB or less.", 413);
    if (upload.status === "deadline") return json("The attachment took too long to upload. Try again.", 408);
    if (upload.status !== "ok") return json("Could not read the file.", 400);
    let form: FormData;
    try { form = await new Response(upload.bytes, { headers: { "Content-Type": type } }).formData(); }
    catch { return json("Could not read the file.", 400); }
    const file = form.get("file");
    if (Array.from(form.keys()).length !== 1 || typeof file === "string" || !file?.size) return json("Choose one attachment.", 400);
    if (file.size > MAX_CHAT_ATTACHMENT_BYTES) return json("Attachments must be 5 MB or less.", 413);
    const contents = new Uint8Array(await file.arrayBuffer());
    const mimeType = detectChatAttachmentType(contents);
    if (!mimeType) return json("Choose a PNG, JPEG, WebP or PDF file.", 415);

    const result = await storeChatAttachment(user.id, target, cleanChatAttachmentName(file.name, mimeType), mimeType, contents, teamId);
    if (result.status === "unavailable") return json("This conversation is unavailable.", 404);
    if (result.status === "quota") return json("Attachment storage is full. Delete attachments you no longer need or contact your team admin.", 409);
    if (desktopPublicKey()) after(() => sendChatDesktopPush(result.message.id));
    return Response.json({ message: result.message }, { status: 201, headers });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") return json("The conversation changed. Please try again.", 409);
    return json("Could not send this attachment.", 503);
  } finally {
    if (lease) await releaseChatUpload(user.id, lease).catch(() => undefined);
  }
}
