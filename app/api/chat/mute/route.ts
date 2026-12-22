import { auth } from "@/lib/auth";
import { canUseMemberChat } from "@/lib/member-chat";
import { getChatMute, muteChangeSchema, muteConversationSchema, setChatMute } from "@/lib/chat-mute";
import { readSmallChatJson, validChatJsonMutation } from "@/lib/chat-request";

const json = (body: { error: string } | { muted: boolean }, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function viewer() {
  const user = (await auth())?.user;
  return user?.id && canUseMemberChat(user.role) ? user.id : null;
}

export async function GET(request: Request) {
  const userId = await viewer();
  if (!userId) return json({ error: "Sign in as a team member." }, 401);
  const query = new URL(request.url).searchParams;
  const parsed = muteConversationSchema.safeParse({ kind: query.get("kind"), id: query.get("id") });
  if (!parsed.success) return json({ error: "Select one conversation." }, 400);
  const muted = await getChatMute(userId, parsed.data);
  return muted === null ? json({ error: "This conversation is unavailable." }, 404) : json({ muted });
}

export async function PATCH(request: Request) {
  if (!validChatJsonMutation(request)) return json({ error: "Invalid chat request." }, 403);
  const userId = await viewer();
  if (!userId) return json({ error: "Sign in as a team member." }, 401);
  const parsed = muteChangeSchema.safeParse(await readSmallChatJson(request, 1024));
  if (!parsed.success) return json({ error: "Invalid mute preference." }, 400);
  try {
    const muted = await setChatMute(userId, parsed.data, parsed.data.muted);
    return muted === null ? json({ error: "This conversation is unavailable." }, 404) : json({ muted });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034")
      return json({ error: "The conversation changed. Please try again." }, 409);
    return json({ error: "Could not save your mute preference." }, 500);
  }
}
