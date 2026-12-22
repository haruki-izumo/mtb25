import { NextResponse } from "next/server";

export function jsonOk(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: corsHeaders(),
  });
}

export function jsonError(err: unknown, fallbackStatus = 500) {
  const e = typeof err === "object" && err !== null ? err as { message?: unknown; status?: number; code?: unknown } : {};
  const explicit = typeof e.status === "number" && e.status >= 400 && e.status < 600 ? e.status : undefined;
  const safeDefaults: Record<number, string> = { 400: "Invalid request", 401: "Unauthorized", 403: "Forbidden", 404: "Not found" };
  const status = explicit ?? (safeDefaults[fallbackStatus] && err instanceof Error &&
    /^(invalid credentials|unauthorized|forbidden|not found|profile not found|application not found)$/i.test(err.message)
    ? fallbackStatus : 500);
  const message = status < 500 && explicit && typeof e.message === "string" ? e.message
    : status < 500 ? safeDefaults[status] ?? "Request could not be completed"
    : status === 503 ? "Service temporarily unavailable" : status === 502 ? "The AI provider could not complete the request" : "Server error";
  const code = typeof e.code === "string" && ["no_api_key", "gemini", "openai"].includes(e.code) ? e.code : undefined;
  return NextResponse.json({ message, ...(code ? { code } : {}) }, { status, headers: corsHeaders() });
}

export function corsHeaders() {
  return {
    "Cache-Control": "private, no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers":
      "Authorization, Content-Type, X-BCD-Client, X-BCD-Token",
  };
}

export function optionsOk() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}
