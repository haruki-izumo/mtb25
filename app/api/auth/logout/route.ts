import { revokePresentedExtensionToken } from "@/lib/rb5/auth-jwt";
import { jsonError, jsonOk, optionsOk } from "@/lib/rb5/http";

export function OPTIONS() { return optionsOk(); }

export async function POST(request: Request) {
  try {
    await revokePresentedExtensionToken(request);
    return jsonOk({ ok: true });
  } catch (error) { return jsonError(error); }
}
