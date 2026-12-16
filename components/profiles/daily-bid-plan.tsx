"use client";

import { useState, useTransition } from "react";
import { saveDailyBidPlan } from "@/app/actions/daily-bid-plan";
import type { MemberBidPlanSettings } from "@/lib/member-bid-plan-settings";
import { MAX_DAILY_BID_TARGET } from "@/lib/daily-bid-plan";

export function DailyBidPlan({
  profileId, timeZone, members, isAdmin,
}: MemberBidPlanSettings & { profileId: string; isAdmin: boolean }) {
  const [selectedId, setSelectedId] = useState("");
  const member = members.find((m) => m.memberId === selectedId) ?? members[0];
  return (
    <section className="space-y-2 rounded-xl border border-slate-200 p-3" aria-labelledby="daily-bid-plan-heading">
      <h3 id="daily-bid-plan-heading" className="font-semibold text-slate-900">Daily bid plan</h3>
      {isAdmin && member && (
        <label className="flex flex-col gap-1">
          Assigned member
          <select value={member.memberId} onChange={(e) => setSelectedId(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1.5">
            {members.map((m) => <option key={m.memberId} value={m.memberId}>{m.name}</option>)}
          </select>
        </label>
      )}
      {!member ? <p>Assign a member to set a daily bid target.</p> : (
        <BidTargetEditor key={member.memberId} profileId={profileId} timeZone={timeZone} {...member} />
      )}
    </section>
  );
}

function BidTargetEditor({
  profileId, timeZone, memberId, currentTarget, scheduled,
}: MemberBidPlanSettings["members"][number] & { profileId: string; timeZone: string }) {
  const [target, setTarget] = useState(String(scheduled?.target ?? currentTarget));
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-2">
      <p>{currentTarget ? `Active target: ${currentTarget} bids per day` : "No active target."}
        {scheduled && <span className="block text-xs text-slate-500">Upcoming change on {scheduled.date}: {scheduled.target ? `${scheduled.target} bids per day` : "Off"}.</span>}
      </p>
      <p className="text-xs text-slate-500">
        Uses the profile timezone ({timeZone}). Counts only this member’s submitted applications on this profile.
      </p>
        <form className="space-y-2" onSubmit={(event) => {
          event.preventDefault();
          setMessage("");
          setError("");
          startTransition(async () => {
            try {
              const result = await saveDailyBidPlan(profileId, memberId, Number(target));
              if (!result.ok) setError(result.error);
              else setMessage(`Saved. Takes effect on ${result.effectiveDate}.`);
            } catch {
              setError("Could not save the bid target. Try again.");
            }
          });
        }}>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1">
              Bids per day
              <input type="number" min={0} max={MAX_DAILY_BID_TARGET} step={1} required
                disabled={pending} value={target} onChange={(e) => setTarget(e.target.value)}
                className="w-28 rounded-lg border border-slate-300 px-2 py-1.5" />
            </label>
            <button type="submit" disabled={pending} className="rounded-lg bg-slate-900 px-3 py-1.5 text-white disabled:opacity-50">
              {pending ? "Saving…" : "Save bid plan"}
            </button>
          </div>
          <p className="text-xs text-slate-500">Enter 0 to turn off the target. Changes start tomorrow.</p>
          {message && <p role="status">{message}</p>}
          {error && <p role="alert" className="text-red-700">{error}</p>}
        </form>
    </div>
  );
}
