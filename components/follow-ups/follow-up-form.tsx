"use client";

import { useActionState, useState } from "react";
import { saveApplicationFollowUp } from "@/app/actions/follow-ups";

const control = "rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900";

export function FollowUpForm({ applicationId, revision, dueOn, note, ownerId, owners }: {
  applicationId: string;
  revision: string;
  dueOn: string;
  note: string;
  ownerId: string;
  owners: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(saveApplicationFollowUp, {});
  const [date, setDate] = useState(dueOn);
  const [text, setText] = useState(note);
  const [selectedOwner, setSelectedOwner] = useState(ownerId);
  return (
    <details className="mt-3 border-t border-slate-100 pt-3">
      <summary className="w-fit cursor-pointer text-sm font-medium text-blue-800 underline underline-offset-2">
        {dueOn ? "Edit next step" : "Plan follow-up"}
      </summary>
      <form action={action} className="mt-3 grid gap-2 sm:grid-cols-2">
        <input type="hidden" name="applicationId" value={applicationId} />
        <input type="hidden" name="revision" value={revision} />
        <label className="grid gap-1 text-xs font-medium text-slate-700 sm:col-span-2">
          Next step
          <input name="note" required maxLength={200} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="e.g. Check in with the recruiter" className={control} />
        </label>
        <label className="grid gap-1 text-xs font-medium text-slate-700">
          Due date
          <input name="dueOn" type="date" min="1900-01-01" max="2199-12-31" required value={date}
            onChange={(e) => setDate(e.target.value)} className={control} />
        </label>
        <label className="grid gap-1 text-xs font-medium text-slate-700">
          Owner
          <select name="ownerId" required value={selectedOwner} onChange={(e) => setSelectedOwner(e.target.value)} className={control}>
            <option value="">Choose an owner</option>
            {owners.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <button type="submit" name="operation" value="save" disabled={pending || state.refreshNeeded}
            className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50">
            {pending ? "Saving…" : "Save next step"}
          </button>
          {dueOn && <button type="submit" name="operation" value="clear" formNoValidate disabled={pending || state.refreshNeeded}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            Mark step done
          </button>}
          {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
          {state.refreshNeeded && <button type="button" onClick={() => window.location.reload()}
            className="text-sm font-medium text-blue-800 underline">Reload latest follow-up</button>}
          {state.saved && <p role="status" className="text-sm text-emerald-700">Saved.</p>}
        </div>
      </form>
    </details>
  );
}
