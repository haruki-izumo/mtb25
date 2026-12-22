"use client";

import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type ChatDestination = { id: string; name: string; kind: "direct" | "group" };
const destinationKey = ({ kind, id }: ChatDestination) => kind + ":" + id;

export function ForwardMessageDialog({ text, targets, close, send }: {
  text: string;
  targets: ChatDestination[];
  close: () => void;
  send: (destination: ChatDestination) => Promise<void>;
}) {
  const [selected, setSelected] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const picker = useRef<HTMLSelectElement>(null);
  const destination = targets.find((value) => destinationKey(value) === selected);

  return <Dialog open onOpenChange={(open, event) => {
    if (!open && inFlight.current) event.cancel();
    else if (!open) close();
  }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md" initialFocus={picker} showCloseButton={!sending}>
      <DialogHeader>
        <DialogTitle>Forward message</DialogTitle>
        <DialogDescription>A copy of this message’s text will be sent to the chat you choose.</DialogDescription>
      </DialogHeader>
      <p className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-100 p-3 text-slate-800 [overflow-wrap:anywhere]">{text}</p>
      <form className="space-y-3" onSubmit={async (event) => {
        event.preventDefault();
        if (!destination || inFlight.current) return;
        inFlight.current = true;
        setSending(true);
        setError("");
        try {
          await send(destination);
          close();
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : "Could not forward the message.");
        } finally {
          inFlight.current = false;
          setSending(false);
        }
      }}>
        <label className="block font-medium text-slate-950">Forward to
          <select ref={picker} required value={selected} disabled={sending} onChange={(event) => setSelected(event.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900">
            <option value="">Choose a conversation</option>
            {(["direct", "group"] as const).map((kind) => {
              const entries = targets.filter((target) => target.kind === kind);
              return entries.length > 0 && <optgroup key={kind} label={kind === "direct" ? "Direct messages" : "Groups"}>
                {entries.map((target) => <option key={destinationKey(target)} value={destinationKey(target)}>{target.name}</option>)}
              </optgroup>;
            })}
          </select>
        </label>
        {!targets.length && <p className="text-slate-600">No other conversations are available.</p>}
        {error && <p role="alert" className="text-rose-700">{error}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" disabled={sending} onClick={close} className="rounded-lg px-3 py-2 hover:bg-slate-100 disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={!destination || sending} className="rounded-lg bg-sky-700 px-3 py-2 font-semibold text-white hover:bg-sky-800 disabled:opacity-50">
            {sending ? "Forwarding…" : "Forward message"}
          </button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
