"use client";

import { useState, useTransition } from "react";
import { saveDailyBidPlan } from "@/app/actions/daily-bid-plan";
import { MAX_DAILY_BID_TARGET } from "@/lib/daily-bid-plan";

export function DailyBidPlan({
  profileId,
  timeZone,
  currentTarget,
  scheduled,
  canEdit,
}: {
  profileId: string;
  timeZone: string;
  currentTarget: number;
  scheduled: { target: number; date: string } | null;
  canEdit: boolean;
}) {
  const [target, setTarget] = useState(String(scheduled?.target ?? currentTarget));
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  return (
    <section className="space-y-2 rounded-xl border border-slate-200 p-3" aria-labelledby="daily-bid-plan-heading">
      <h3 id="daily-bid-plan-heading" className="font-semibold text-slate-900">Daily bid plan</h3>
      <p>{currentTarget ? `${currentTarget} bids per day` : "No active target."}</p>
      {scheduled && <p>Scheduled for {scheduled.date}: {scheduled.target ? `${scheduled.target} bids per day` : "Off"}.</p>}
      <p className="text-xs text-slate-500">
        Uses the profile timezone ({timeZone}). Counts applications marked as submitted, not résumé drafts.
      </p>
      {canEdit && (
        <form className="space-y-2" onSubmit={(event) => {
          event.preventDefault();
          setMessage("");
          setError("");
          startTransition(async () => {
            try {
              const result = await saveDailyBidPlan(profileId, Number(target));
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
      )}
    </section>
  );
}
