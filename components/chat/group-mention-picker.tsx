"use client";
import { useState, type RefObject } from "react";
import { uniqueMentionMembers, type MentionMember } from "@/lib/chat-mention-text";

export function GroupMentionPicker({ groupId, viewerId, draft, setDraft, textareaRef, disabled }: {
  groupId: string; viewerId: string; draft: string; setDraft: (value: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [members, setMembers] = useState<MentionMember[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function toggle() {
    if (open) { setOpen(false); return; }
    setOpen(true); setBusy(true); setError("");
    try {
      const query = new URLSearchParams({ group: groupId, view: "members" });
      const response = await fetch(`/api/chat?${query}`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
      if (!response.ok) throw new Error("Unavailable");
      const data = await response.json() as { members: MentionMember[] };
      setMembers(uniqueMentionMembers(data.members).filter(member => member.id !== viewerId));
    } catch { setError("Could not load teammates in this group."); }
    finally { setBusy(false); }
  }
  function insert(member: MentionMember) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? start;
    const before = draft.slice(0, start).replace(/(^|\s)@$/u, "$1");
    const gap = before && !/\s$/u.test(before) ? " " : "";
    const tag = `@[${member.name.trim()}] `;
    const next = before + gap + tag + draft.slice(end);
    if (next.length > 4000) { setError("There isn’t room to add that mention."); return; }
    setDraft(next);
    setOpen(false);
    const caret = before.length + gap.length + tag.length;
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(caret, caret); });
  }
  return <div className="mb-1.5">
    <button type="button" className="rounded px-2 py-1 text-xs font-medium text-sky-800 hover:bg-sky-100 disabled:opacity-40" disabled={disabled || busy} aria-expanded={open} onClick={() => void toggle()}>
      @ Mention teammate
    </button>
    {open && !busy && !error && (members.length > 0 ? <select aria-label="Teammate to mention" value="" disabled={disabled} onChange={(event) => {
      const member = members.find(item => item.id === event.target.value);
      if (member) insert(member);
    }} className="ml-1 max-w-[16rem] rounded border border-slate-300 px-2 py-1 text-xs text-slate-900">
      <option value="">Choose a teammate</option>
      {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
    </select> : <span className="ml-2 text-xs text-slate-500">No uniquely named teammates available.</span>)}
    {open && busy && <span role="status" className="ml-2 text-xs text-slate-500">Loading teammates…</span>}
    {open && error && <span role="status" className="ml-2 text-xs text-rose-700">{error}</span>}
  </div>;
}
