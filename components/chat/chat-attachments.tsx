"use client";
import { useRef, useState } from "react";
import { Download, FileText, Paperclip } from "lucide-react";
import { CHAT_ATTACHMENT_TYPES, MAX_CHAT_ATTACHMENT_BYTES, type ChatAttachmentInfo } from "@/lib/chat-attachment-policy";

export type ChatAttachmentMessage = {
  id: string; senderId: string; senderName: string; body: string;
  createdAt: string; readAt: string | null; editedAt: string | null; deletedAt: string | null;
  forwarded: boolean; replyTo: null; reactions: []; attachment: ChatAttachmentInfo;
};

export function ChatAttachmentPicker({ target, disabled, onSent, onError }: {
  target: { kind: "direct" | "group"; id: string };
  disabled?: boolean;
  onSent: (message: ChatAttachmentMessage) => void;
  onError: (text: string) => void;
}) {
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);

  async function send() {
    if (!file || inFlight.current || disabled) return;
    inFlight.current = true;
    setBusy(true);
    onError("");
    try {
      const data = new FormData();
      data.set("file", file);
      const query = new URLSearchParams({ [target.kind === "group" ? "groupId" : "peerId"]: target.id });
      const result = await fetch(`/api/chat/attachments?${query}`, { method: "POST", headers: { "X-Member-Chat": "1" }, body: data, signal: AbortSignal.timeout(30_000) });
      const payload = await result.json() as { message?: ChatAttachmentMessage; error?: string };
      if (!result.ok || !payload.message?.attachment) { onError(payload.error ?? "Could not send this attachment."); return; }
      setFile(undefined);
      onSent(payload.message);
    } catch { onError("Delivery couldn’t be confirmed. Check this conversation before trying again."); }
    finally { inFlight.current = false; setBusy(false); }
  }

  return <div className="relative shrink-0">
    <input ref={picker} type="file" aria-label="Choose an image or PDF" accept={CHAT_ATTACHMENT_TYPES.join(",")} className="hidden" onChange={(event) => {
      const chosen = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (!chosen) return;
      if (!chosen.size || chosen.size > MAX_CHAT_ATTACHMENT_BYTES) {
        setFile(undefined);
        onError("Choose a non-empty image or PDF that is 5 MB or less.");
      } else {
        onError("");
        setFile(chosen);
      }
    }} />
    <button type="button" title="Attach an image or PDF" aria-label="Attach an image or PDF" disabled={disabled || busy} onClick={() => picker.current?.click()} className="grid size-10 place-items-center rounded-lg border border-slate-200 bg-white text-sky-800 hover:bg-sky-50 disabled:opacity-50">
      <Paperclip aria-hidden className="size-4" />
    </button>
    {file && <div className="absolute bottom-full left-0 z-30 mb-2 w-60 rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-lg">
      <span className="block break-all font-medium">{file.name}</span>
      <div className="mt-2 flex justify-end gap-3">
        <button type="button" disabled={busy} onClick={() => setFile(undefined)}>Cancel</button>
        <button type="button" disabled={busy || disabled} className="font-semibold text-sky-800" onClick={send}>{busy ? "Sending…" : "Send attachment"}</button>
      </div>
    </div>}
  </div>;
}

export function ChatAttachmentView({ attachment }: { attachment: ChatAttachmentInfo }) {
  const url = `/api/chat/attachments?id=${encodeURIComponent(attachment.id)}`;
  const image = attachment.mimeType.startsWith("image/");
  return <div className="min-w-0 max-w-full space-y-1.5">
    {image && (
      // The public Next image optimizer must not proxy private files.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={`${url}&preview=1`} alt={attachment.fileName} loading="lazy" decoding="async" className="block max-h-60 w-auto max-w-full rounded-lg object-contain" />
    )}
    <a href={url} download className="flex w-fit max-w-full items-center gap-1.5 text-xs font-medium text-sky-800 underline" aria-label={`Download ${attachment.fileName}`}>
      {image ? <Download aria-hidden className="size-4 shrink-0" /> : <FileText aria-hidden className="size-4 shrink-0" />}
      <span className="break-all">{attachment.fileName} · {Math.max(1, Math.round(attachment.sizeBytes / 1024)).toLocaleString()} KB</span>
    </a>
  </div>;
}
