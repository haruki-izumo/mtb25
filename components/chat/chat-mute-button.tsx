"use client";
import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";

export function ChatMuteButton({ kind, id }: { kind: "direct" | "group"; id: string }) {
  const [muted, setMuted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ kind, id });
    void fetch(`/api/chat/mute?${query}`, { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("Unavailable");
      const data = await response.json() as { muted: boolean };
      if (!controller.signal.aborted) setMuted(data.muted);
    }).catch(() => { if (!controller.signal.aborted) setNotice("Could not load this chat’s notification setting."); });
    return () => controller.abort();
  }, [kind, id]);
  async function toggle() {
    if (muted === null || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/chat/mute", {
        method: "PATCH", headers: { "Content-Type": "application/json", "X-Member-Chat": "1" },
        body: JSON.stringify({ kind, id, muted: !muted }), signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("Unavailable");
      const data = await response.json() as { muted: boolean };
      setMuted(data.muted);
      setNotice(data.muted ? "Chat muted. Unread messages still appear in the inbox." : "Chat unmuted.");
    } catch { setNotice("Could not update this chat’s notification setting."); }
    finally { setBusy(false); }
  }
  const label = muted ? "Unmute chat" : "Mute chat";
  return <>
    <button type="button" title={label} aria-label={label} aria-pressed={muted === true} disabled={busy || muted === null} onClick={() => void toggle()} className="shrink-0 rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-sky-600 disabled:opacity-40">
      {muted ? <BellOff aria-hidden className="size-5" /> : <Bell aria-hidden className="size-5" />}
    </button>
    {notice && <span role="status" className="sr-only">{notice}</span>}
  </>;
}
