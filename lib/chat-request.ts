/** Bound the bytes before parsing a signed-in chat request. */
export async function readChatBytes(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = request.body?.getReader();
  if (!reader || Number(request.headers.get("content-length")) > limit) return null;
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) { void reader.cancel().catch(() => undefined); return null; }
      chunks.push(part.value);
    }
    const result = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
    return result;
  } catch { return null; }
  finally { reader.releaseLock(); }
}

export async function readSmallChatJson(request: Request, limit = 2048) {
  const body = await readChatBytes(request, limit);
  if (!body) return null;
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)) as unknown; }
  catch { return null; }
}

export function validChatJsonMutation(request: Request) {
  return request.headers.get("x-member-chat") === "1" &&
    /^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "");
}
