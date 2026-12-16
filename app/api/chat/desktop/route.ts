import { auth } from "@/lib/auth";
import { canUseMemberChat } from "@/lib/member-chat";
import {
  countDesktopUnread, desktopPublicKey, desktopRegistration, desktopRequestSchema,
  registerDesktop, unregisterDesktop,
} from "@/lib/chat-desktop";

function json<T>(data: T, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function currentUser() {
  const user = (await auth())?.user;
  return user?.id && canUseMemberChat(user.role) ? user : null;
}

export async function GET() {
  const user = await currentUser();
  if (!user) return json({ error: "Sign in as a team member." }, 401);
  return json({ publicKey: desktopPublicKey() });
}

export async function POST(request: Request) {
  // A cross-origin browser request cannot send the custom header without a
  // CORS preflight. This endpoint does not enable CORS.
  if (request.headers.get("x-mtb25-desktop") !== "1" ||
      !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    return json({ error: "Invalid desktop request." }, 403);
  }
  const user = await currentUser();
  if (!user) return json({ error: "Sign in as a team member." }, 401);
  const reader = request.body?.getReader();
  if (!reader) return json({ error: "Invalid desktop request." }, 400);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let input: unknown;
  try {
    let count = 0;
    let text = "";
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      count += part.value.byteLength;
      if (count > 4096) {
        await reader.cancel();
        return json({ error: "Desktop request is too large." }, 413);
      }
      text += decoder.decode(part.value, { stream: true });
    }
    input = JSON.parse(text + decoder.decode());
  } catch {
    return json({ error: "Invalid desktop request." }, 400);
  } finally { reader.releaseLock(); }
  const parsed = desktopRequestSchema.safeParse(input);
  if (!parsed.success) return json({ error: "Unsupported push subscription. Use Edge or Chrome." }, 400);
  const data = parsed.data;
  if (data.action === "subscribe") {
    if (!desktopPublicKey()) return json({ error: "Desktop notifications are not configured." }, 503);
    try {
      return await registerDesktop(user.id, data) ? json({ enabled: true }, 201)
        : json({ error: "This account cannot add another device." }, 409);
    } catch {
      return json({ error: "Could not enable notifications. Try again." }, 409);
    }
  }
  if (data.action === "unsubscribe") {
    await unregisterDesktop(user.id, data.endpoint);
    return json({ enabled: false });
  }
  const enabled = await desktopRegistration(user.id, data.endpoint, data.action === "state" ? data.registrationId : undefined);
  if (data.action === "check") return json({ enabled });
  if (!enabled) return json({ error: "This device is not subscribed." }, 404);
  return json({ unread: await countDesktopUnread(user.id) });
}
