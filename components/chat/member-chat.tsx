"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";

type Peer = { id: string; name: string };
type Message = { id: string; senderId: string; body: string; createdAt: string };
type History = { messages: Message[]; olderCursor: string | null };
const POLL_MS = 8_000;
const MESSAGE_LIMIT = 4_000;
const time = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function combine(current: Message[], next: Message[]) {
  const unique = new Map(current.map((message) => [message.id, message]));
  for (const message of next) unique.set(message.id, message);
  if (unique.size === current.length) return current;
  return [...unique.values()].sort((a, b) =>
    a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 :
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
}

export function MemberChat({ viewerId, peers }: { viewerId: string; peers: Peer[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const selected = peers.find((peer) => peer.id === selectedId);
  const visiblePeers = peers.filter(({ name }) => name.toLowerCase().includes(search.trim().toLowerCase()));

  if (!peers.length) {
    return (
      <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        No teammates are available. An administrator can check your team assignment.
      </p>
    );
  }
  return (
    <div className="grid gap-3 md:grid-cols-[minmax(12rem,1fr)_3fr]">
      <aside aria-label="Teammates" className={cn(
        "min-w-0 rounded-2xl border border-slate-200 bg-white p-3",
        selected && "hidden md:block",
      )}>
        <label htmlFor="chat-member-search" className="text-sm font-semibold">Teammates</label>
        <input id="chat-member-search" value={search} onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by name" className="my-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <ul className="max-h-[55vh] space-y-0.5 overflow-y-auto">
          {visiblePeers.map((peer) => (
            <li key={peer.id}>
              <button type="button" onClick={() => setSelectedId(peer.id)} aria-pressed={peer.id === selectedId}
                className={cn("w-full break-words rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100",
                  peer.id === selectedId && "bg-blue-50 font-semibold text-blue-900")}>
                {peer.name}
              </button>
            </li>
          ))}
        </ul>
        {!visiblePeers.length && <p className="px-3 py-2 text-sm text-slate-500">No matching teammates.</p>}
      </aside>

      {selected ? (
        <Conversation key={selected.id} viewerId={viewerId} peer={selected} onBack={() => setSelectedId(null)} />
      ) : (
        <div className="grid min-h-40 place-content-center rounded-2xl border border-slate-200 bg-white p-4 text-center text-sm text-slate-600">
          <MessageSquare aria-hidden="true" className="mx-auto mb-2 size-6" />
          Choose a teammate to open a conversation.
        </div>
      )}
    </div>
  );
}

function Conversation({ viewerId, peer, onBack }: { viewerId: string; peer: Peer; onBack: () => void }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [older, setOlder] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState("");
  const [sendError, setSendError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const scrollMode = useRef<{ previousHeight: number; top: number } | "end" | null>("end");
  const lifecycle = useRef<AbortController | null>(null);
  const blocked = useRef(false);
  const historyUrl = `/api/chat?peer=${encodeURIComponent(peer.id)}`;

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    let timer: ReturnType<typeof setTimeout>;
    let inFlight = false;
    let initialized = false;

    async function refresh() {
      if (inFlight || controller.signal.aborted || blocked.current) return;
      clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      inFlight = true;
      try {
        const response = await fetch(historyUrl, { signal: controller.signal, cache: "no-store" });
        if (controller.signal.aborted) return;
        if ([401, 403, 404].includes(response.status)) {
          blocked.current = true;
          setUnavailable(true);
          setMessages([]);
          setOlder(null);
          setError("This conversation is no longer available. Reload Chat to check your access.");
          return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json() as History;
        if (controller.signal.aborted || blocked.current) return;
        if (!initialized) {
          initialized = true;
          setOlder(data.olderCursor);
        }
        const element = scroller.current;
        if (scrollMode.current === null && element && element.scrollHeight - element.scrollTop - element.clientHeight < 72) {
          scrollMode.current = "end";
        }
        setMessages((current) => combine(current, data.messages));
        setError("");
      } catch {
        if (!controller.signal.aborted) setError("Could not refresh this conversation. Retrying shortly.");
      } finally {
        inFlight = false;
        if (!controller.signal.aborted) {
          setLoading(false);
          if (!blocked.current && document.visibilityState === "visible") timer = setTimeout(refresh, POLL_MS);
        }
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible") void refresh();
      else clearTimeout(timer);
    }
    void refresh();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [historyUrl]);

  useEffect(() => {
    const element = scroller.current;
    const mode = scrollMode.current;
    if (!element || !mode) return;
    element.scrollTop = mode === "end" ? element.scrollHeight : mode.top + element.scrollHeight - mode.previousHeight;
    scrollMode.current = null;
  }, [messages]);

  async function loadOlder() {
    const signal = lifecycle.current?.signal;
    if (!older || loadingOlder || !signal || blocked.current) return;
    setLoadingOlder(true);
    try {
      const response = await fetch(`${historyUrl}&before=${encodeURIComponent(older)}`, { signal, cache: "no-store" });
      if (!response.ok) throw new Error();
      const data = await response.json() as History;
      if (signal.aborted || blocked.current) return;
      const element = scroller.current;
      if (element) scrollMode.current = { previousHeight: element.scrollHeight, top: element.scrollTop };
      setMessages((current) => combine(current, data.messages));
      setOlder(data.olderCursor);
      setError("");
    } catch {
      if (!signal.aborted && !blocked.current) setError("Could not load older messages. Try again.");
    } finally {
      if (!signal.aborted) setLoadingOlder(false);
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const signal = lifecycle.current?.signal;
    if (sending || !draft.trim() || !signal || blocked.current) return;
    setSending(true);
    setSendError("");
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Member-Chat": "1" },
        body: JSON.stringify({ peerId: peer.id, body: draft }),
        signal,
      });
      const result = await response.json() as { message?: Message; error?: string };
      if (signal.aborted || blocked.current) return;
      if (!response.ok || !result.message) {
        setSendError(result.error ?? "Could not send this message.");
        return;
      }
      const message = result.message;
      scrollMode.current = "end";
      setMessages((current) => combine(current, [message]));
      setDraft("");
    } catch {
      if (!signal.aborted) setSendError("Delivery could not be confirmed. Check the conversation before retrying.");
    } finally {
      if (!signal.aborted) setSending(false);
    }
  }

  return (
    <section aria-label={`Conversation with ${peer.name}`}
      className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <header className="flex min-w-0 items-center gap-3 border-b border-slate-200 px-4 py-3">
        <button type="button" onClick={onBack} className="shrink-0 rounded px-1 text-sm font-medium text-blue-700 md:hidden">
          ← Teammates
        </button>
        <h2 className="break-all font-semibold text-slate-950">{peer.name}</h2>
      </header>
      <div ref={scroller} tabIndex={0} role="log" aria-label="Messages" aria-live="polite"
        className="h-[48dvh] min-h-40 space-y-3 overflow-y-auto overscroll-contain px-4 py-3 md:h-[54dvh]">
        {older && (
          <button type="button" onClick={loadOlder} disabled={loadingOlder}
            className="mx-auto block rounded-lg px-3 py-1 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50">
            {loadingOlder ? "Loading…" : "Load older messages"}
          </button>
        )}
        {loading && <p className="text-sm text-slate-500">Loading messages…</p>}
        {!loading && !error && !messages.length && <p className="text-sm text-slate-500">No messages yet.</p>}
        {messages.map((message) => {
          const mine = message.senderId === viewerId;
          return (
            <article key={message.id} className={cn(
              "w-fit max-w-[88%] rounded-2xl px-3 py-2",
              mine ? "ml-auto bg-blue-50 text-blue-950" : "bg-slate-100 text-slate-900",
            )}>
              <div className="mb-1 flex flex-wrap items-baseline gap-x-2 text-xs">
                <span className="font-semibold">{mine ? "You" : peer.name}</span>
                <time dateTime={message.createdAt} className="text-slate-500">{time.format(new Date(message.createdAt))}</time>
              </div>
              <p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{message.body}</p>
            </article>
          );
        })}
      </div>
      {error && <p role="status" className="mx-4 my-2 text-sm text-rose-700">{error}</p>}
      {!unavailable && <form onSubmit={send} className="space-y-2 border-t border-slate-200 p-3">
        {sendError && <p role="alert" className="text-sm text-rose-700">{sendError}</p>}
        <label htmlFor="member-chat-draft" className="sr-only">Write a message</label>
        <div className="flex items-end gap-2">
          <textarea id="member-chat-draft" value={draft} onChange={(event) => setDraft(event.target.value)}
            readOnly={sending} rows={2} maxLength={MESSAGE_LIMIT} placeholder="Write a message"
            className="min-w-0 flex-1 resize-y rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <button type="submit" disabled={sending || !draft.trim()}
            className="rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
            {sending ? "Sending…" : "Send"}
          </button>
        </div>
      </form>}
    </section>
  );
}
