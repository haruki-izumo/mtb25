import { createHash } from "node:crypto";
import { after } from "next/server";
import { desktopPublicKey, sendChatDesktopPush } from "@/lib/chat-desktop";
import { chatTypingSchema, readChatTyping, writeChatTyping } from "@/lib/chat-typing";
import { auth } from "@/lib/auth";
import { forwardChatMessage, forwardMessageSchema } from "@/lib/chat-forward";
import {
  canUseMemberChat, changeChatMessage, changeMessageSchema, chatIdSchema, chatSearchSchema,
  getChatHistory, getChatInbox, searchChat, sendChatMessage, sendMessageSchema,
} from "@/lib/member-chat";
import {
  changeGroupChat, createChatGroup, getGroupChatHistory, getGroupChatInbox,
  getGroupMembers, groupPatchSchema, groupPostSchema, searchGroupChat, sendGroupChatMessage,
} from "@/lib/group-chat";

function json<T>(data: T, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function chatAccount() {
  const user = (await auth())?.user;
  if (!user?.id) return { response: json({ error: "Sign in to use chat." }, 401) };
  if (!canUseMemberChat(user.role)) return { response: json({ error: "Chat is for team members." }, 403) };
  return { user };
}

export async function GET(request: Request) {
  const account = await chatAccount();
  if (account.response) return account.response;
  const query = new URL(request.url).searchParams;
  if (query.get("view") === "inbox") {
    const [peers, groups] = await Promise.all([getChatInbox(account.user.id), getGroupChatInbox(account.user.id)]);
    return unchangedOrJson(request, { peers, groups });
  }
  const groupId = query.get("group");
  const isGroup = groupId !== null;
  if (isGroup && query.has("peer")) return json({ error: "Select one conversation." }, 400);
  const peer = chatIdSchema.safeParse(groupId ?? query.get("peer"));
  const before = query.get("before");
  if (!peer.success || (before !== null && !chatIdSchema.safeParse(before).success)) {
    return json({ error: "Invalid conversation request." }, 400);
  }
  if (isGroup && query.get("view") === "members") {
    const data = await getGroupMembers(account.user.id, peer.data);
    return data ? json(data) : json({ error: "This conversation is unavailable." }, 404);
  }
  const term = query.get("q");
  if (term !== null) {
    const search = chatSearchSchema.safeParse(term);
    if (!search.success) return json({ error: "Search for 2–100 characters." }, 400);
    const results = isGroup ? await searchGroupChat(account.user.id, peer.data, search.data)
      : await searchChat(account.user.id, peer.data, search.data);
    return results ? json({ results }) : json({ error: "This conversation is unavailable." }, 404);
  }
  const history = isGroup ? await getGroupChatHistory(account.user.id, peer.data, before ?? undefined)
    : await getChatHistory(account.user.id, peer.data, before ?? undefined);
  if (!history) return json({ error: "This conversation is unavailable." }, 404);
  const typing = before ? 0 : await readChatTyping(account.user.id, peer.data, isGroup).catch(() => 0);
  return unchangedOrJson(request, history, { "X-Chat-Typing-Ms": String(typing) });
}

function unchangedOrJson(request: Request, data: unknown, extraHeaders: Record<string, string> = {}) {
  const serialized = JSON.stringify(data);
  const etag = '"' + createHash("sha256").update(serialized).digest("base64url") + '"';
  const headers = { "Cache-Control": "private, no-store", "Content-Type": "application/json", ETag: etag, ...extraHeaders };
  return request.headers.get("if-none-match") === etag
    ? new Response(null, { status: 304, headers })
    : new Response(serialized, { headers });
}

async function readJson(request: Request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let input = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 32_000) {
        await reader.cancel();
        return null;
      }
      input += decoder.decode(value, { stream: true });
    }
    return JSON.parse(input + decoder.decode()) as unknown;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function validMutation(request: Request) {
  // Browser requests from other origins cannot add this header without a
  // successful CORS preflight. This endpoint does not enable CORS.
  return request.headers.get("x-member-chat") === "1" &&
    /^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "");
}

export async function POST(request: Request) {
  if (!validMutation(request)) return json({ error: "Invalid message request." }, 403);
  const account = await chatAccount();
  if (account.response) return account.response;
  const input = await readJson(request);
  try {
    const typing = chatTypingSchema.safeParse(input);
    if (typing.success) {
      await writeChatTyping(account.user.id, typing.data);
      return new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
    }
    const forwarded = forwardMessageSchema.safeParse(input);
    if (forwarded.success) {
      const message = await forwardChatMessage(account.user.id, forwarded.data);
      if (message && desktopPublicKey()) after(() => sendChatDesktopPush(message.id));
      return message ? json({ message }, 201) : json({ error: "The message changed or one of these chats is no longer available. Refresh before trying again." }, 404);
    }
    const grouped = groupPostSchema.safeParse(input);
    if (grouped.success) {
      if ("action" in grouped.data) {
        const created = await createChatGroup(account.user.id, grouped.data);
        return created ? json({ group: created }, 201) : json({ error: "Choose at least two eligible teammates." }, 400);
      }
      const message = await sendGroupChatMessage(account.user.id, grouped.data);
      if (message && desktopPublicKey()) after(() => sendChatDesktopPush(message.id));
      return message ? json({ message }, 201) : json({ error: "This conversation is unavailable." }, 404);
    }
    const parsed = sendMessageSchema.safeParse(input);
    if (!parsed.success) return json({ error: "Invalid chat request. Check the message or group details." }, 400);
    const message = await sendChatMessage(account.user.id, parsed.data);
    if (message && desktopPublicKey()) after(() => sendChatDesktopPush(message.id));
    return message ? json({ message }, 201) : json({ error: "This conversation is unavailable." }, 404);
  } catch (error) {
    // Don't expose the body or database exception in the response or app logs.
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") {
      return json({ error: "The conversation changed. Please try again." }, 409);
    }
    return json({ error: "Could not send this message. Please try again." }, 500);
  }
}

export async function PATCH(request: Request) {
  if (!validMutation(request)) return json({ error: "Invalid message request." }, 403);
  const account = await chatAccount();
  if (account.response) return account.response;
  const input = await readJson(request);
  try {
    const grouped = groupPatchSchema.safeParse(input);
    if (grouped.success) {
      const changed = await changeGroupChat(account.user.id, grouped.data);
      return changed ? json(changed) : json({ error: "This message or group action is unavailable." }, 404);
    }
    const parsed = changeMessageSchema.safeParse(input);
    if (!parsed.success) return json({ error: "Invalid message change." }, 400);
    const changed = await changeChatMessage(account.user.id, parsed.data);
    return changed ? json(changed) : json({ error: "This message is unavailable." }, 404);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") {
      return json({ error: "The conversation changed. Please try again." }, 409);
    }
    return json({ error: "Could not update this message. Please try again." }, 500);
  }
}
