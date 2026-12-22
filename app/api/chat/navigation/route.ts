import { Prisma } from "@prisma/client";
import { readSmallChatJson, validChatJsonMutation } from "@/lib/chat-request";
import { auth } from "@/lib/auth";
import { canUseMemberChat, chatIdSchema } from "@/lib/member-chat";
import { chatNavigationTarget, chatPinAction, changeChatPin, listPinsForConversation, readChatWindow } from "@/lib/chat-navigation";

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function viewer() {
  const user = (await auth())?.user;
  return user?.id && canUseMemberChat(user.role) ? user.id : null;
}

export async function GET(request: Request) {
  const user = await viewer();
  if (!user) return json({ error: "Sign in to use chat." }, 401);
  const query = new URL(request.url).searchParams;
  const target = chatNavigationTarget.safeParse({ kind: query.get("kind"), id: query.get("id") });
  if (!target.success) return json({ error: "Choose a conversation." }, 400);
  const raw = query.get("around");
  if (raw !== null) {
    const message = chatIdSchema.safeParse(raw);
    if (!message.success) return json({ error: "Invalid message." }, 400);
    const window = await readChatWindow(user, target.data, message.data);
    return window ? json(window) : json({ error: "This message is no longer available." }, 404);
  }
  const pins = await listPinsForConversation(user, target.data);
  return pins ? json({ pins }) : json({ error: "This conversation is unavailable." }, 404);
}

export async function PATCH(request: Request) {
  if (!validChatJsonMutation(request)) return json({ error: "Invalid pin request." }, 403);
  const user = await viewer();
  if (!user) return json({ error: "Sign in to use chat." }, 401);
  const parsed = chatPinAction.safeParse(await readSmallChatJson(request));
  if (!parsed.success) return json({ error: "Invalid pin request." }, 400);
  try {
    const change = await changeChatPin(user, parsed.data);
    return change ? json(change) : json({ error: "This message cannot be pinned or unpinned." }, 404);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return json({ error: "The conversation changed. Try again." }, 409);
    return json({ error: "Could not update pinned messages." }, 500);
  }
}
