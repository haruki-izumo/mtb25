import { z } from "zod";
import { loginWithPassword } from "@/lib/rb5/auth-jwt";
import { jsonError, jsonOk, optionsOk } from "@/lib/rb5/http";
import { consumeLoginAttempt, LOGIN_RETRY_SECONDS } from "@/lib/login-throttle";
import { readSmallChatJson } from "@/lib/chat-request";

const credentials = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) });

export function OPTIONS() { return optionsOk(); }

export async function POST(req: Request) {
  try {
    const body = credentials.safeParse(await readSmallChatJson(req, 4096));
    if (!body.success) return jsonError(Object.assign(new Error("Invalid credentials"), { status: 401 }));
    if (!await consumeLoginAttempt(body.data.email, req.headers)) {
      const response = jsonError(Object.assign(new Error("Too many sign-in attempts. Try again later."), { status: 429 }));
      response.headers.set("Retry-After", String(LOGIN_RETRY_SECONDS));
      return response;
    }
    const result = await loginWithPassword(body.data.email, body.data.password);
    if (!result) return jsonError(Object.assign(new Error("Invalid credentials"), { status: 401 }));
    return jsonOk(result);
  } catch (error) { return jsonError(error); }
}
