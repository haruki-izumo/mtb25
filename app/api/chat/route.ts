import { auth } from "@/lib/auth";
import {
  canUseMemberChat, chatIdSchema, getChatHistory, sendChatMessage, sendMessageSchema,
} from "@/lib/member-chat";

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
  const peer = chatIdSchema.safeParse(query.get("peer"));
  const before = query.get("before");
  if (!peer.success || (before !== null && !chatIdSchema.safeParse(before).success)) {
    return json({ error: "Invalid conversation request." }, 400);
  }
  const history = await getChatHistory(account.user.id, peer.data, before ?? undefined);
  return history ? json(history) : json({ error: "This conversation is unavailable." }, 404);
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

export async function POST(request: Request) {
  // Browser requests from other origins cannot add this header without a
  // successful CORS preflight. This endpoint does not enable CORS.
  if (request.headers.get("x-member-chat") !== "1" ||
      !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    return json({ error: "Invalid message request." }, 403);
  }
  const account = await chatAccount();
  if (account.response) return account.response;
  const parsed = sendMessageSchema.safeParse(await readJson(request));
  if (!parsed.success) return json({ error: "Enter a message of 1–4,000 characters." }, 400);
  try {
    const message = await sendChatMessage(account.user.id, parsed.data);
    return message ? json({ message }, 201) : json({ error: "This conversation is unavailable." }, 404);
  } catch (error) {
    // Don't expose the body or database exception in the response or app logs.
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") {
      return json({ error: "The conversation changed. Please try again." }, 409);
    }
    return json({ error: "Could not send this message. Please try again." }, 500);
  }
}
