"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowDown, Check, CheckCheck, MessageCircle, Pin, Search, Send, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ChatAttachmentPicker, ChatAttachmentView } from "@/components/chat/chat-attachments";
import type { ChatAttachmentInfo } from "@/lib/chat-attachment-policy";
import { useChatPoll, useChatTyping } from "@/components/chat/use-chat-activity";
import { ChatMuteButton } from "@/components/chat/chat-mute-button";
import { GroupMentionPicker } from "@/components/chat/group-mention-picker";
import { displayGroupMentions } from "@/lib/chat-mention-text";
import { ForwardMessageDialog, type ChatDestination } from "@/components/chat/forward-message-dialog";
import { MessageActionArea, MessageActionButton, type MessageAction } from "@/components/chat/message-actions";
import { DesktopChatControls } from "@/components/chat/desktop-chat-controls";

type GroupFields = { memberCount: number; canManage: boolean };
type Peer = {
  id: string; name: string; avatarColor: string; preview: string | null;
  latestAt: string | null; latestFromMe: boolean | null; unread: number; mentionUnread?: number;
  group?: GroupFields;
};
type GroupEntry = Omit<Peer, "group" | "avatarColor"> & GroupFields;
type GroupMember = { id: string; name: string };
type GroupDetails = { canManage: boolean; members: GroupMember[] };
type Quote = { id: string; senderId: string; senderName?: string; body: string; deletedAt: string | null };
type Message = Quote & {
  createdAt: string; pinnedAt?: string | null; forwarded?: boolean; readAt: string | null; editedAt: string | null; replyTo: Quote | null;
  attachment?: ChatAttachmentInfo | null;
  mentionedUserIds?: string[];
  reactions: { memberId: string; emoji: string }[];
};
type PinEntry = { id: string; preview: string };
type History = { pins?: PinEntry[]; messages: Message[]; olderCursor: string | null; readCreatedAt?: string | null; readMessageId?: string | null };
type SearchResult = Pick<Message, "id" | "senderId" | "senderName" | "body" | "createdAt">;
type Composer = { action: "reply" | "edit"; message: Message };
type Change = { action: "read" | "delete"; messageId: string } |
  { action: "react"; messageId: string; emoji: string | null } |
  { action: "edit"; messageId: string; body: string };

const reactions = ["👍", "❤️", "😂", "🎉", "🔥", "👀"] as const;
const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const button = "rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-sky-600";

function avatar(peer: Peer, compact = false) {
  if (peer.group) return <span aria-hidden="true" className={cn("grid shrink-0 place-items-center rounded-full bg-indigo-700 text-white", compact ? "size-9" : "size-11")}><Users className="size-5" /></span>;
  const initials = peer.name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase();
  const color = /^#[\da-f]{6}$/i.test(peer.avatarColor) ? peer.avatarColor : "#0369a1";
  return <span aria-hidden="true" style={{ backgroundColor: color }} className={cn(
    "grid shrink-0 place-items-center rounded-full text-sm font-bold text-white [text-shadow:0_1px_3px_#000]", compact ? "size-9" : "size-11",
  )}>{initials || "?"}</span>;
}

function merge(current: Message[], next: Message[]) {
  if (!next.length) return current;
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of next) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

class ChatError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function chatWrite(method: "POST" | "PATCH", body: object, signal?: AbortSignal) {
  const response = await fetch("/api/chat", {
    method, signal, headers: { "Content-Type": "application/json", "X-Member-Chat": "1" },
    body: JSON.stringify(body),
  });
  const result = await response.json() as { message?: Message; error?: string; group?: { id: string } };
  if (!response.ok) throw new ChatError(response.status, result.error ?? "Could not update chat.");
  return result;
}

export function MemberChat({ viewerId, peers: initial, groups: initialGroups }: {
  viewerId: string; peers: Peer[]; groups: GroupEntry[];
}) {
  const [peers, setPeers] = useState(initial);
  const [groups, setGroups] = useState(initialGroups);
  const [selectedId, setSelectedId] = useState<string>();
  const [filter, setFilter] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [creating, setCreating] = useState(false);
  const onInbox = useCallback((data: { peers: Peer[]; groups: GroupEntry[] }) => {
    setPeers(data.peers);
    setGroups(data.groups);
  }, []);
  const onInboxError = useCallback((status?: number) => {
    if (status === 401 || status === 403) { setPeers([]); setGroups([]); }
  }, []);
  const refreshInbox = useChatPoll("/api/chat?view=inbox", 15_000, onInbox, onInboxError);
  const entries = [
    ...groups.map(({ memberCount, canManage, ...entry }): Peer => ({ ...entry, avatarColor: "", group: { memberCount, canManage } })),
    ...peers,
  ].sort((a, b) => (b.latestAt ?? "").localeCompare(a.latestAt ?? ""));
  const selected = entries.find((entry) => (entry.group ? "group:" : "peer:") + entry.id === selectedId);
  const visible = entries.filter((entry) => (!unreadOnly || entry.unread > 0) && entry.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const unreadTotal = entries.reduce((sum, entry) => sum + entry.unread, 0);
  return (
    <div className="mx-auto max-w-[86rem]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="hidden items-baseline gap-2 md:flex">
          <h1 className="text-xl font-semibold text-slate-950">Messages</h1>
          <span className="text-sm text-slate-600">Private team chat</span>
        </div>
        <div className="ml-auto"><DesktopChatControls unread={unreadTotal} refresh={refreshInbox} /></div>
      </div>
      <div className="grid min-h-[65dvh] grid-cols-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:h-[calc(100dvh-7rem)] md:grid-cols-[minmax(15rem,0.9fr)_minmax(0,2fr)]">
        <aside aria-label="Conversations" className={cn("min-h-0 min-w-0 flex-col bg-white md:flex md:border-r md:border-slate-200", selected ? "hidden" : "flex")}>
          <div className="space-y-3 border-b border-slate-100 p-3.5">
            <div className="flex items-center justify-between md:hidden">
              <h1 className="text-lg font-semibold">Messages</h1><MessageCircle className="size-5 text-sky-600" aria-hidden="true" />
            </div>
            <label className="flex items-center gap-2 rounded-xl bg-slate-100 px-3 text-slate-500">
              <Search className="size-4 shrink-0" aria-hidden="true" />
              <input aria-label="Search teammates" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Search chats or teammates"
                className="w-full bg-transparent py-2.5 text-sm text-slate-900 outline-none" />
            </label>
            <div className="flex gap-2 text-xs">
              <button type="button" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)} className={cn("rounded-full px-3 py-1.5 font-semibold", !unreadOnly ? "bg-sky-100 text-sky-800" : "bg-slate-100 text-slate-600")}>All chats</button>
              <button type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)} className={cn("rounded-full px-3 py-1.5 font-semibold", unreadOnly ? "bg-sky-100 text-sky-800" : "bg-slate-100 text-slate-600")}>Unread{unreadTotal ? ` (${unreadTotal})` : ""}</button>
            </div>
            <button type="button" aria-expanded={creating} onClick={() => setCreating(!creating)} className="flex items-center gap-1.5 text-sm font-semibold text-sky-800">
              <Users aria-hidden="true" className="size-4" /> New group
            </button>
            {creating && <GroupMemberForm teammates={peers} minimum={2} onDone={() => setCreating(false)} create={async (selection, name) => {
              const result = await chatWrite("POST", { action: "create", name, userIds: selection });
              if (!result.group) throw new Error("Could not create the group.");
              setSelectedId("group:" + result.group.id);
              setFilter("");
              setUnreadOnly(false);
              refreshInbox();
            }} />}
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {visible.map((peer) => {
              const key = (peer.group ? "group:" : "peer:") + peer.id;
              return <li key={key}>
              <button type="button" aria-pressed={key === selectedId} aria-label={peer.name}
                onClick={() => { setSelectedId(key); setCreating(false); }}
                className={cn("flex w-full min-w-0 items-center gap-3 rounded-xl px-2.5 py-3 text-left hover:bg-slate-50", key === selectedId && "bg-sky-50 hover:bg-sky-50")}>
                {avatar(peer)}
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{peer.name}</span>
                    {peer.latestAt && <time dateTime={peer.latestAt} className="shrink-0 text-[11px] text-slate-500">{day.format(new Date(peer.latestAt)) === day.format(new Date()) ? time.format(new Date(peer.latestAt)) : day.format(new Date(peer.latestAt))}</time>}
                  </span>
                  <span className="mt-1 flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-xs text-slate-600">{peer.latestFromMe ? "You: " : ""}{peer.preview || (peer.group ? `${peer.group.memberCount} members · New group` : "Start a conversation")}</span>
                    {!!peer.mentionUnread && <span aria-label="Unread mention" title="Unread mention" className="shrink-0 rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">@</span>}
                    {peer.unread > 0 && <span aria-label={`${peer.unread} unread`} className="rounded-full bg-sky-700 px-1.5 py-0.5 text-[10px] font-bold text-white">{peer.unread > 99 ? "99+" : peer.unread}</span>}
                  </span>
                </span>
              </button>
            </li>;})}
            {!visible.length && <li className="p-3 text-sm text-slate-600">{entries.length ? "No matching conversations." : "No teammates available. Check your team assignment with an admin."}</li>}
          </ul>
        </aside>
        {selected ? <Conversation key={selectedId} viewerId={viewerId} peer={selected} teammates={peers} conversations={entries} onBack={() => setSelectedId(undefined)} refreshInbox={refreshInbox} />
          : <div className="hidden place-content-center bg-[#e7eff5] p-8 text-center md:grid">
            <span className="mx-auto mb-4 rounded-2xl bg-white/80 p-4 text-sky-700"><MessageCircle aria-hidden="true" className="size-8" /></span>
            <p className="text-lg font-semibold text-slate-800">Choose a conversation</p>
            <p className="mt-1 text-sm text-slate-600">Find a teammate to start a private chat.</p>
          </div>}
      </div>
    </div>
  );
}

function GroupMemberForm({ teammates, minimum, onDone, create, invite }: {
  teammates: GroupMember[]; minimum: number; onDone: () => void;
  create?: (ids: string[], name: string) => Promise<void>;
  invite?: (ids: string[]) => Promise<void>;
}) {
  const [selection, setSelection] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <form className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-sm" onSubmit={async (event) => {
    event.preventDefault();
    if (busy || selection.length < minimum || (create && !title.trim())) return;
    setBusy(true);
    setError("");
    try {
      if (create) await create(selection, title.trim());
      else if (invite) await invite(selection);
      onDone();
    } catch (error) {
      setError(error instanceof ChatError ? error.message : "Could not save group membership.");
    } finally { setBusy(false); }
  }}>
    {create && <label className="block text-xs font-semibold">Group name
      <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={80}
        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-normal" required />
    </label>}
    <fieldset className="max-h-36 overflow-auto">
      <legend className="mb-1 text-xs font-semibold">{create ? "Choose at least two teammates" : "Choose teammates to add"}</legend>
      {teammates.map((member) => <label key={member.id} className="flex items-center gap-2 rounded p-1 hover:bg-white">
        <input type="checkbox" checked={selection.includes(member.id)} disabled={busy || (selection.length >= 49 && !selection.includes(member.id))}
          onChange={(e) => setSelection((old) => e.target.checked ? [...old, member.id] : old.filter((id) => id !== member.id))} />
        {member.name}
      </label>)}
      {!teammates.length && <p className="text-xs text-slate-600">No additional teammates are available.</p>}
    </fieldset>
    {invite && <p className="text-xs text-slate-600">New members can only see messages sent after they join.</p>}
    {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
    <div className="flex gap-2">
      <button type="submit" disabled={busy || selection.length < minimum || !!create && !title.trim()}
        className="rounded-md bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{create ? "Create group" : "Add members"}</button>
      <button type="button" disabled={busy} onClick={onDone} className="px-2 text-xs text-slate-700">Cancel</button>
    </div>
  </form>;
}

function Conversation({ viewerId, peer, teammates, conversations, onBack, refreshInbox }: {
  viewerId: string; peer: Peer; teammates: Peer[]; conversations: Peer[]; onBack: () => void; refreshInbox: () => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [initialized, setInitialized] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [older, setOlder] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [olderBusy, setOlderBusy] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [draft, setDraft] = useState("");
  const [composer, setComposer] = useState<Composer>();
  const [forwards, setForwards] = useState<Message>();
  const [notice, setNotice] = useState("");
  const [pins, setPins] = useState<PinEntry[]>([]);
  const [pinsExpanded, setPinsExpanded] = useState(false);
  const [jumpWindow, setJumpWindow] = useState<Message[] | null>(null);
  const [jumpTarget, setJumpTarget] = useState<string>();
  const jumpRequest = useRef<AbortController | null>(null);
  const [atEnd, setAtEnd] = useState(true);
  const [details, setDetails] = useState<GroupDetails | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string>();
  const [searchBusy, setSearchBusy] = useState(false);
  const view = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const initial = useRef(true);
  const scrolling = useRef<{ top: number; height: number } | "end" | null>("end");
  const readThrough = useRef<string | null>(null);
  const writeInFlight = useRef(false);
  const latest = useRef<Message[]>([]);
  const mayRead = useRef(true);
  const isGroup = !!peer.group;
  const { typing, receive, announce } = useChatTyping(peer.id, isGroup);
  const viewingOlder = jumpWindow !== null;
  const shownMessages = jumpWindow ?? messages;
  const navigationTarget = { kind: isGroup ? "group" as const : "direct" as const, id: peer.id };
  const navUrl = "/api/chat/navigation?" + new URLSearchParams(navigationTarget);
  const historyUrl = `/api/chat?${isGroup ? "group" : "peer"}=${encodeURIComponent(peer.id)}`;
  const name = (id: string, senderName?: string) => id === viewerId ? "You" : senderName ?? peer.name;
  const readCursor = useRef<{ id: string | null; date: string | null }>({ id: null, date: null });
  async function loadGroupDetails() {
    try {
      const r = await fetch(historyUrl + "&view=members", { cache: "no-store" });
      if (!r.ok) throw new Error();
      const result = await r.json() as GroupDetails;
      if (mayRead.current) setDetails(result);
    } catch { setActionError("Could not load group members."); }
  }

  const nearEnd = useCallback(() => {
    const e = view.current;
    return !e || e.scrollHeight - e.scrollTop - e.clientHeight < 72;
  }, []);
  const markLatest = useCallback(async () => {
    if (viewingOlder || !nearEnd() || !mayRead.current || document.visibilityState !== "visible" || !document.hasFocus()) return;
    const unread = latest.current.findLast((m) => {
      if (m.deletedAt || m.senderId === viewerId) return false;
      if (!isGroup) return !m.readAt;
      const cursor = readCursor.current;
      return !cursor.date || m.createdAt > cursor.date || (m.createdAt === cursor.date && m.id > (cursor.id ?? ""));
    });
    if (!unread || readThrough.current === unread.id) return;
    readThrough.current = unread.id;
    try {
      await chatWrite("PATCH", { [isGroup ? "groupId" : "peerId"]: peer.id, messageId: unread.id, action: "read" });
      refreshInbox();
    } catch { if (readThrough.current === unread.id) readThrough.current = null; }
  }, [isGroup, nearEnd, peer.id, refreshInbox, viewerId, viewingOlder]);
  const onHistory = useCallback((data: History) => {
    if (initial.current) {
      initial.current = false;
      setOlder(data.olderCursor);
    }
    if (scrolling.current === null && nearEnd()) scrolling.current = "end";
    latest.current = data.messages;
    if (data.pins) setPins(data.pins);
    readCursor.current = { id: data.readMessageId ?? null, date: data.readCreatedAt ?? null };
    setMessages((old) => merge(old, data.messages));
    setInitialized(true);
    setError("");
  }, [nearEnd]);
  const onError = useCallback((status?: number) => {
    if (status === 401 || status === 403 || status === 404) {
      mayRead.current = false;
      setUnavailable(true);
      latest.current = [];
      setMessages([]);
      setPins([]);
      setJumpWindow(null);
      setJumpTarget(undefined);
      jumpRequest.current?.abort();
      setOlder(null);
      setResults(null);
      setComposer(undefined);
      setDraft("");
      setDetails(null);
      setError("This conversation is no longer available.");
    } else {
      setError("Could not refresh chat. Retrying shortly.");
    }
  }, []);
  const refresh = useChatPoll(historyUrl, 8_000, onHistory, onError, receive, 3_000);
  useEffect(() => {
    const e = view.current;
    const scroll = scrolling.current;
    if (!viewingOlder && e && scroll) e.scrollTop = scroll === "end" ? e.scrollHeight : scroll.top + e.scrollHeight - scroll.height;
    scrolling.current = null;
    void markLatest();
  }, [messages, markLatest, viewingOlder]);
  useEffect(() => () => jumpRequest.current?.abort(), []);
  useEffect(() => {
    if (!jumpTarget || unavailable) return;
    const target = document.getElementById("chat-message-" + jumpTarget);
    target?.scrollIntoView({ block: "center" });
    target?.focus({ preventScroll: true });
  }, [jumpTarget, jumpWindow, unavailable]);
  useEffect(() => {
    window.addEventListener("focus", markLatest);
    document.addEventListener("visibilitychange", markLatest);
    return () => {
      window.removeEventListener("focus", markLatest);
      document.removeEventListener("visibilitychange", markLatest);
    };
  }, [markLatest]);

  function backToLatest() {
    jumpRequest.current?.abort();
    scrolling.current = "end";
    setJumpTarget(undefined);
    setJumpWindow(null);
    setAtEnd(true);
  }

  async function jumpToMessage(id: string) {
    if (!mayRead.current) return;
    jumpRequest.current?.abort();
    const controller = new AbortController();
    jumpRequest.current = controller;
    setActionError("");
    try {
      const response = await fetch(navUrl + "&around=" + encodeURIComponent(id), {
        cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
      });
      if (!response.ok) throw new ChatError(response.status, "This message is no longer available.");
      const window = await response.json() as { messages: Message[] };
      if (controller.signal.aborted || !mayRead.current) return;
      setJumpWindow(window.messages);
      setJumpTarget(id);
    } catch (error) {
      if (!controller.signal.aborted) setActionError(error instanceof ChatError ? error.message : "Could not jump to this message.");
    }
  }

  async function togglePin(message: Message) {
    if (writeInFlight.current || !mayRead.current) return;
    writeInFlight.current = true;
    setBusy(true);
    setNotice("");
    setActionError("");
    try {
      const response = await fetch(navUrl, {
        method: "PATCH", headers: { "Content-Type": "application/json", "X-Member-Chat": "1" },
        body: JSON.stringify({ target: navigationTarget, messageId: message.id, pinned: !message.pinnedAt }),
        signal: AbortSignal.timeout(10_000),
      });
      const result = await response.json() as { pinnedAt: string | null; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update pinned messages.");
      if (!mayRead.current) return;
      const applyPin = (rows: Message[]) => rows.map((row) => row.id === message.id ? { ...row, pinnedAt: result.pinnedAt } : row);
      setMessages(applyPin);
      setJumpWindow((old) => old ? applyPin(old) : old);
      setPins((old) => {
        const rest = old.filter((pin) => pin.id !== message.id);
        return result.pinnedAt ? [{ id: message.id, preview: message.body.slice(0, 160) }, ...rest].slice(0, 20) : rest;
      });
      setNotice(result.pinnedAt ? "Message pinned." : "Message unpinned.");
      refresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not update pinned messages.");
    } finally { writeInFlight.current = false; setBusy(false); }
  }

  async function loadOlder() {
    if (!older || olderBusy) return;
    setOlderBusy(true);
    try {
      const r = await fetch(`${historyUrl}&before=${encodeURIComponent(older)}`, { cache: "no-store" });
      if (!r.ok) throw new ChatError(r.status, "Could not load older messages.");
      const data = await r.json() as History;
      if (!mayRead.current) return;
      if (view.current) scrolling.current = { top: view.current.scrollTop, height: view.current.scrollHeight };
      setMessages((old) => merge(old, data.messages));
      setOlder(data.olderCursor);
    } catch (error) {
      if (error instanceof ChatError && [401, 403, 404].includes(error.status)) onError(error.status);
      else setActionError("Could not load older messages.");
    } finally { setOlderBusy(false); }
  }

  async function change(input: Change) {
    if (writeInFlight.current || !mayRead.current) return false;
    writeInFlight.current = true;
    setBusy(true);
    setActionError("");
    try {
      await chatWrite("PATCH", { ...input, [isGroup ? "groupId" : "peerId"]: peer.id });
      if (!mayRead.current) return false;
      // Update already-loaded older messages immediately, too.
      const applyChange = (old: Message[]) => old.map((message) => {
        if (message.id !== input.messageId) {
          if (message.replyTo?.id === input.messageId && (input.action === "edit" || input.action === "delete")) {
            return { ...message, replyTo: { ...message.replyTo,
              body: input.action === "edit" ? input.body.slice(0, 140) : "",
              deletedAt: input.action === "delete" ? new Date().toISOString() : null } };
          }
          return message;
        }
        if (input.action === "edit") return { ...message, body: input.body, editedAt: new Date().toISOString() };
        if (input.action === "delete") return { ...message, attachment: null, pinnedAt: null, body: "", deletedAt: new Date().toISOString(), reactions: [] };
        if (input.action === "react") return { ...message, reactions: [
          ...message.reactions.filter((reaction) => reaction.memberId !== viewerId),
          ...(input.emoji ? [{ memberId: viewerId, emoji: input.emoji }] : []),
        ] };
        return message;
      });
      setMessages(applyChange);
      setJumpWindow((old) => old ? applyChange(old) : old);
      if (input.action === "delete") setPins((old) => old.filter((pin) => pin.id !== input.messageId));
      if (input.action === "edit" || input.action === "delete") setResults(null);
      refresh();
      refreshInbox();
      return true;
    } catch (error) {
      if (error instanceof ChatError && [401, 403].includes(error.status)) onError(error.status);
      else setActionError(error instanceof ChatError ? error.message : "Could not update this message.");
      return false;
    } finally { writeInFlight.current = false; setBusy(false); }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || writeInFlight.current || unavailable) return;
    announce(false);
    if (composer?.action === "edit") {
      if (await change({ action: "edit", messageId: composer.message.id, body })) {
        setComposer(undefined);
        setDraft("");
      }
      return;
    }
    writeInFlight.current = true;
    setBusy(true);
    setActionError("");
    try {
      const result = await chatWrite("POST", { [isGroup ? "groupId" : "peerId"]: peer.id, body, replyToId: composer?.message.id });
      if (!mayRead.current) return;
      const message = result.message;
      if (!message) throw new Error();
      backToLatest();
      setMessages((old) => merge(old, [message]));
      setDraft("");
      setComposer(undefined);
      refresh();
      refreshInbox();
    } catch (error) {
      if (error instanceof ChatError && [401, 403].includes(error.status)) onError(error.status);
      else setActionError(error instanceof ChatError ? error.message : "Delivery couldn’t be confirmed. Check the conversation before retrying.");
    } finally { writeInFlight.current = false; setBusy(false); }
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (searchBusy || term.trim().length < 2) return;
    setSearchBusy(true);
    setActionError("");
    try {
      const r = await fetch(`${historyUrl}&q=${encodeURIComponent(term.trim())}`, { cache: "no-store" });
      if (!r.ok) throw new ChatError(r.status, "Could not search this conversation.");
      const data = await r.json() as { results: SearchResult[] };
      if (mayRead.current) setResults(data.results);
    } catch (error) {
      if (error instanceof ChatError && [401, 403, 404].includes(error.status)) onError(error.status);
      else setActionError("Could not search this conversation.");
    } finally { setSearchBusy(false); }
  }

  function startComposer(action: Composer["action"], message: Message) {
    setComposer({ action, message });
    if (action === "edit") setDraft(message.body);
    requestAnimationFrame(() => textarea.current?.focus());
  }

  const forwardTargets: ChatDestination[] = conversations.filter((entry) => entry.id !== peer.id || !!entry.group !== isGroup)
    .map((entry) => ({ id: entry.id, name: entry.name, kind: entry.group ? "group" : "direct" }));

  async function copyMessage(body: string) {
    setNotice("");
    setActionError("");
    try {
      await navigator.clipboard.writeText(body);
      setNotice("Message copied.");
    } catch {
      setActionError("Could not access the clipboard. Select the text and copy it manually.");
    }
  }

  function runMessageAction(action: MessageAction, message: Message) {
    if (message.deletedAt || unavailable) return;
    if (action === "reply" || action === "edit") startComposer(action, message);
    else if (action === "copy") void copyMessage(isGroup || message.forwarded ? displayGroupMentions(message.body) : message.body);
    else if (action === "delete") setDeleteTarget(message.id);
    else if (action === "pin") void togglePin(message);
    else if (action === "forward") {
      setNotice("");
      setActionError("");
      requestAnimationFrame(() => setForwards(message));
    } else {
      const current = message.reactions.find((reaction) => reaction.memberId === viewerId)?.emoji;
      void change({ action: "react", messageId: message.id, emoji: current === action.emoji ? null : action.emoji });
    }
  }

  return (
    <section aria-label={`Conversation with ${peer.name}`} className="relative flex h-[calc(100dvh-6rem)] min-h-[26rem] min-w-0 flex-col md:h-auto md:min-h-0">
      <header className="flex min-w-0 items-center gap-2 border-b border-slate-200 bg-white px-2 py-2.5 sm:px-4">
        <button type="button" onClick={onBack} aria-label="Back to conversations" className={cn(button, "md:hidden")}><ArrowLeft className="size-5" /></button>
        {avatar(peer, true)}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-slate-950">{peer.name}</h2>
          <p className="text-xs text-slate-500">{peer.group ? `${peer.group.memberCount} members · Private group` : "Direct message"}</p>
        </div>
        {isGroup && <button type="button" aria-label="Group members" aria-expanded={!!details}
          onClick={() => { if (details) { setDetails(null); setInviteOpen(false); setConfirmLeave(false); } else void loadGroupDetails(); }}
          className={button}><Users className="size-5" /></button>}
        {!unavailable && <ChatMuteButton key={historyUrl} kind={navigationTarget.kind} id={peer.id} />}
        <button type="button" aria-label="Search conversation" aria-expanded={searchOpen}
          onClick={() => { setSearchOpen(!searchOpen); setResults(null); }} className={button}>{searchOpen ? <X className="size-5" /> : <Search className="size-5" />}</button>
      </header>

      {details && !unavailable && <section aria-label="Group members" className="max-h-[45%] space-y-2 overflow-auto border-b border-slate-200 bg-white px-3 py-2.5 text-sm">
        <h3 className="font-semibold">Group members</h3>
        <p className="break-words text-xs text-slate-700">{details.members.map((member) => member.id === viewerId ? "You" : member.name).join(" · ")}</p>
        <div className="flex gap-3 text-xs">
          {details.canManage && <button type="button" onClick={() => setInviteOpen(!inviteOpen)} className="font-semibold text-sky-800">Invite teammates</button>}
          <button type="button" onClick={() => setConfirmLeave(!confirmLeave)} className="font-semibold text-rose-700">Leave group</button>
        </div>
        {inviteOpen && details.canManage && <GroupMemberForm teammates={teammates.filter((candidate) => !details.members.some((member) => member.id === candidate.id))}
          minimum={1} invite={async (userIds) => {
            await chatWrite("PATCH", { action: "invite", groupId: peer.id, userIds });
            await loadGroupDetails();
            refreshInbox();
          }} onDone={() => setInviteOpen(false)} />}
        {confirmLeave && <div className="flex flex-wrap items-center gap-3 text-xs">
          <span>You will lose access to this conversation.</span>
          <button type="button" disabled={busy} className="font-semibold text-rose-700" onClick={async () => {
            if (writeInFlight.current) return;
            writeInFlight.current = true;
            setBusy(true);
            try {
              await chatWrite("PATCH", { action: "leave", groupId: peer.id });
              onBack();
              refreshInbox();
            } catch { setActionError("Could not leave the group."); }
            finally { writeInFlight.current = false; setBusy(false); }
          }}>Confirm leave</button>
          <button type="button" onClick={() => setConfirmLeave(false)}>Cancel</button>
        </div>}
      </section>}
      {searchOpen && !unavailable && <div className="border-b border-slate-200 bg-white p-2.5">
        <form onSubmit={search} className="flex gap-2">
          <input aria-label="Find a message" value={term} onChange={(e) => setTerm(e.target.value)} maxLength={100} placeholder="Find a message..."
            className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 py-2 text-sm" />
          <button type="submit" disabled={searchBusy || term.trim().length < 2} className="rounded-lg bg-sky-700 px-3 text-sm font-semibold text-white disabled:opacity-50">{searchBusy ? "Searching…" : "Search"}</button>
        </form>
        {results && <ul aria-label="Search results" className="mt-2 max-h-36 overflow-y-auto text-xs">
          {!results.length && <li className="py-2 text-slate-600">No matching messages.</li>}
          {results.map((result) => <li key={result.id} className="border-b border-slate-100 py-2">
            <button type="button" className="w-full rounded p-1 text-left hover:bg-sky-50 focus-visible:outline-sky-600" onClick={() => void jumpToMessage(result.id)}>
              <span className="block font-semibold">{name(result.senderId, result.senderName)} · {day.format(new Date(result.createdAt))}</span>
              <span className="block break-words text-slate-600">{isGroup ? displayGroupMentions(result.body) : result.body}</span>
            </button>
          </li>)}
        </ul>}
      </div>}

      {!!pins.length && !unavailable && <section aria-label="Pinned messages" className="border-b border-sky-100 bg-sky-50 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2">
          <Pin aria-hidden className="size-4 shrink-0 text-sky-700" />
          <button type="button" className="min-w-0 flex-1 truncate rounded p-1 text-left font-semibold text-sky-900 hover:bg-sky-100"
            onClick={() => void jumpToMessage(pins[0].id)}>Pinned: {pins[0].preview}</button>
          {pins.length > 1 && <button type="button" aria-expanded={pinsExpanded} className="shrink-0 rounded px-2 py-1 text-sky-800 hover:bg-sky-100"
            onClick={() => setPinsExpanded(!pinsExpanded)}>{pinsExpanded ? "Hide pins" : "Show pins"}</button>}
        </div>
        {pinsExpanded && pins.length > 1 && <ul className="max-h-28 overflow-auto">
          {pins.slice(1).map((pin) => <li key={pin.id}><button type="button" onClick={() => void jumpToMessage(pin.id)}
            className="w-full truncate rounded p-1.5 text-left text-sky-900 hover:bg-sky-100">{pin.preview}</button></li>)}
        </ul>}
      </section>}
      {viewingOlder && <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-1.5 text-xs">
        <span>Viewing a message in context</span>
        <button type="button" onClick={backToLatest} className="rounded px-2 py-1 font-semibold text-sky-800 hover:bg-sky-100">Back to latest</button>
      </div>}

      <div className="relative flex min-h-0 flex-1 bg-[#e5eef5] [background-image:radial-gradient(#91a9bc48_1px,transparent_1px)] [background-size:18px_18px]">
        <div ref={view} tabIndex={0} role="log" aria-label="Messages" aria-live="polite"
          onScroll={() => { const end = nearEnd(); setAtEnd(end); if (end) void markLatest(); }}
          className="min-h-0 w-full flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 py-3 sm:px-7">
          {!viewingOlder && older && <button type="button" onClick={loadOlder} disabled={olderBusy} className="mx-auto block rounded-full bg-white px-3 py-1 text-xs font-semibold text-sky-800 shadow-sm">{olderBusy ? "Loading…" : "Load older messages"}</button>}
          {!initialized && !error && <p className="py-4 text-center text-sm text-slate-700">Loading messages…</p>}
          {initialized && !messages.length && !error && <p className="mx-auto my-6 w-fit rounded-full bg-white/80 px-3 py-1 text-xs text-slate-600">No messages yet. Say hello!</p>}
          {shownMessages.map((message, index) => {
            const mine = message.senderId === viewerId;
            const date = day.format(new Date(message.createdAt));
            const differentDay = index === 0 || day.format(new Date(shownMessages[index - 1].createdAt)) !== date;
            const mineReaction = message.reactions.find((reaction) => reaction.memberId === viewerId)?.emoji;
            const actions = message.deletedAt || unavailable ? undefined : {
              canCopy: !message.attachment, canForward: !message.attachment && forwardTargets.length > 0, canEdit: mine && !message.forwarded && !message.attachment, canDelete: mine,
              canPin: !isGroup || peer.group?.canManage, pinned: !!message.pinnedAt,
              reactions, activeReaction: mineReaction, busy,
            };
            return <div key={message.id} id={`chat-message-${message.id}`} tabIndex={-1} className={cn("rounded-xl outline-none", jumpTarget === message.id && "bg-sky-200/50 ring-2 ring-sky-600")}>
              {differentDay && <p className="mx-auto mt-3 mb-2 w-fit rounded-full bg-slate-600/90 px-2.5 py-1 text-[11px] font-semibold text-white">{date}</p>}
              <MessageActionArea actions={actions} onAction={(action) => runMessageAction(action, message)} className={cn("group relative w-fit max-w-[91%] rounded-2xl px-3 py-2 shadow-xs sm:max-w-[78%]",
                mine ? "ml-auto rounded-br-sm bg-[#d7efff]" : "rounded-bl-sm bg-white")}>
                {isGroup && !mine && <div className="mb-1 text-xs font-semibold text-indigo-800">{name(message.senderId, message.senderName)}</div>}
                {isGroup && !message.deletedAt && message.mentionedUserIds?.includes(viewerId) && <p className="mb-1 text-xs font-semibold text-sky-800">Mentioned you</p>}
                {message.forwarded && !message.deletedAt && <p className="mb-1 text-xs font-medium text-sky-800">Forwarded message</p>}
                {message.replyTo && !message.deletedAt && <button type="button" disabled={!!message.replyTo.deletedAt} onClick={() => message.replyTo && void jumpToMessage(message.replyTo.id)} className="mb-1.5 block max-w-full rounded-md border-l-2 border-sky-600 bg-sky-800/5 px-2 py-1 text-left text-xs [overflow-wrap:anywhere] hover:bg-sky-100 disabled:opacity-70">
                  <span className="block font-semibold text-sky-800">{name(message.replyTo.senderId, message.replyTo.senderName)}</span>
                  <span className="line-clamp-2 text-slate-600">{message.replyTo.deletedAt ? "Deleted message" : isGroup ? displayGroupMentions(message.replyTo.body) : message.replyTo.body}</span>
                </button>}
                <div className="flex min-w-0 items-start gap-1">
                  {message.attachment && !message.deletedAt ? <ChatAttachmentView attachment={message.attachment} /> :
                    <p className={cn("min-w-0 flex-1 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]", message.deletedAt && "text-slate-500 italic")}>{message.deletedAt ? "Message deleted" : isGroup || message.forwarded ? displayGroupMentions(message.body) : message.body}</p>}
                  {actions && <MessageActionButton actions={actions} onAction={(action) => runMessageAction(action, message)} />}
                </div>
                {deleteTarget === message.id && !message.deletedAt && <div className="my-1 rounded-lg bg-white p-2 text-xs text-slate-700">
                  <p className="mb-1 font-semibold">{isGroup ? "Delete this message for everyone?" : "Delete this message for both people?"}</p>
                  <div className="flex gap-3">
                    <button type="button" disabled={busy} onClick={async () => { if (await change({ action: "delete", messageId: message.id })) setDeleteTarget(undefined); }} className="font-semibold text-rose-700">{isGroup ? "Delete for everyone" : "Delete for both"}</button>
                    <button type="button" onClick={() => setDeleteTarget(undefined)} className="text-slate-700">Cancel</button>
                  </div>
                </div>}
                <div className="mt-1 flex flex-wrap items-center justify-end gap-1.5 text-[10px] text-slate-600">
                  {!message.deletedAt && reactions.flatMap((emoji) => {
                    const count = message.reactions.filter((r) => r.emoji === emoji).length;
                    return count ? [<button key={emoji} type="button" aria-label={`${emoji} reaction, ${count}`} aria-pressed={mineReaction === emoji} disabled={busy}
                      onClick={() => void change({ action: "react", messageId: message.id, emoji: mineReaction === emoji ? null : emoji })}
                      className={cn("rounded-full bg-white px-1.5 py-0.5 text-xs", mineReaction === emoji && "ring-1 ring-sky-600")}>{emoji} {count}</button>] : [];
                  })}
                  {message.editedAt && !message.deletedAt && <span>edited</span>}
                  <time dateTime={message.createdAt}>{time.format(new Date(message.createdAt))}</time>
                  {mine && !message.deletedAt && (message.readAt && !isGroup
                    ? <CheckCheck role="img" aria-label="Read" className="size-4 text-sky-700" />
                    : <Check role="img" aria-label="Sent" className="size-4" />)}
                </div>
              </MessageActionArea>
            </div>;
          })}
        </div>
        {!viewingOlder && !atEnd && <button type="button" aria-label="Jump to latest messages" className="absolute right-3 bottom-3 rounded-full border border-slate-200 bg-white p-2 text-sky-800 shadow"
          onClick={() => { if (view.current) view.current.scrollTop = view.current.scrollHeight; void markLatest(); }}><ArrowDown className="size-4" /></button>}
      </div>

      {forwards && !unavailable && <ForwardMessageDialog key={forwards.id} text={isGroup || forwards.forwarded ? displayGroupMentions(forwards.body) : forwards.body} targets={forwardTargets}
        close={() => setForwards(undefined)} send={async ({ kind, id, name }) => {
          try {
            const result = await chatWrite("POST", {
              action: "forward", messageId: forwards.id, expectedBody: forwards.body,
              from: { kind: isGroup ? "group" : "direct", id: peer.id }, to: { kind, id },
            }, AbortSignal.timeout(15_000));
            if (!result.message) throw new Error();
            setNotice(`Message forwarded to ${name}.`);
            refreshInbox();
          } catch (failure) {
            if (failure instanceof ChatError) throw failure;
            throw new Error("Delivery couldn’t be confirmed. Check the destination chat before trying again.");
          }
        }} />}
      {notice && <p role="status" className="border-t border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700">{notice}</p>}
      {(error || actionError) && <p role="status" className="border-t border-slate-200 bg-white px-3 py-1.5 text-xs text-rose-700">{error || actionError}</p>}
      {typing && !unavailable && !viewingOlder && <p role="status" className="bg-white px-3 py-1 text-xs text-slate-600">{isGroup ? "Someone is typing…" : `${peer.name} is typing…`}</p>}
      {!unavailable && <form onSubmit={send} className="border-t border-slate-200 bg-white p-2.5 sm:px-4">
        {composer && <div className="mb-2 flex min-w-0 items-center gap-2 rounded-lg bg-sky-50 px-2.5 py-1.5">
          <div className="min-w-0 flex-1 text-xs">
            <div className="font-semibold text-sky-800">{composer.action === "edit" ? "Editing message" : `Replying to ${name(composer.message.senderId, composer.message.senderName)}`}</div>
            <div className="truncate text-slate-600">{composer.message.body}</div>
          </div>
          <button type="button" className={button} aria-label="Cancel reply or edit" onClick={() => { if (composer.action === "edit") setDraft(""); setComposer(undefined); }}><X className="size-4" /></button>
        </div>}
        {isGroup && <GroupMentionPicker groupId={peer.id} viewerId={viewerId} draft={draft} setDraft={setDraft} textareaRef={textarea} disabled={busy} />}
        <div className="flex items-end gap-2">
          <ChatAttachmentPicker target={navigationTarget} disabled={busy || !!composer} onError={setActionError} onSent={(message) => {
            if (!mayRead.current) return;
            backToLatest();
            setMessages((old) => merge(old, [message]));
            refresh();
            refreshInbox();
          }} />
          <textarea ref={textarea} aria-label="Write a message" rows={1} placeholder="Write a message…" maxLength={4000} value={draft} readOnly={busy}
            onChange={(e) => { setDraft(e.target.value); announce(composer?.action !== "edit" && !!e.target.value.trim()); }}
            onBlur={() => announce(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer:fine)").matches) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            className="max-h-28 min-h-10 min-w-0 flex-1 resize-y rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm focus:outline-sky-600" />
          <button type="submit" aria-label={composer?.action === "edit" ? "Save edit" : "Send"} disabled={busy || !draft.trim()}
            className="grid size-10 shrink-0 place-items-center rounded-full bg-sky-700 text-white hover:bg-sky-800 disabled:opacity-40">
            {composer?.action === "edit" ? <Check className="size-5" /> : <Send className="size-4" />}
          </button>
        </div>
      </form>}
    </section>
  );
}
