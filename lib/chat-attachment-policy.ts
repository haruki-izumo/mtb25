export const MAX_CHAT_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const CHAT_ATTACHMENT_TYPES = ["image/png", "image/jpeg", "image/webp", "application/pdf"] as const;
export type ChatAttachmentType = typeof CHAT_ATTACHMENT_TYPES[number];
export type ChatAttachmentInfo = { id: string; fileName: string; mimeType: string; sizeBytes: number };
const extensions: Record<ChatAttachmentType, string> = {
  "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "application/pdf": ".pdf",
};

export function detectChatAttachmentType(bytes: Uint8Array): ChatAttachmentType | null {
  const has = (at: number, values: readonly number[]) => values.every((value, i) => bytes[at + i] === value);
  if (bytes.length > MAX_CHAT_ATTACHMENT_BYTES) return null;
  if (bytes.length >= 33 && has(0, [137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82])) return "image/png";
  if (bytes.length >= 12 && has(0, [255,216,255]) && has(bytes.length - 2, [255,217])) return "image/jpeg";
  if (bytes.length >= 20 && has(0, [82,73,70,70]) && has(8, [87,69,66,80]) &&
    (has(12,[86,80,56,32]) || has(12,[86,80,56,76]) || has(12,[86,80,56,88])) &&
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true) + 8 === bytes.length) return "image/webp";
  if (bytes.length >= 14 && has(0, [37,80,68,70,45]) && /%%EOF\s*$/.test(new TextDecoder().decode(bytes.subarray(-1024)))) return "application/pdf";
  return null;
}

export function cleanChatAttachmentName(name: string, type: ChatAttachmentType) {
  const leaf = name.split(/[\\/]/).at(-1) ?? "";
  const stem = leaf.replace(/\.[^.]*$/, "").replace(/[^a-zA-Z0-9._ -]/g, "_").trim().replace(/^[. ]+|[. ]+$/g, "");
  return (stem.slice(0, 150) || "attachment") + extensions[type];
}
