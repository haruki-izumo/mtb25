"use client";

import { useActionState, useState } from "react";
import { markImportedJobApplied, removeSavedJobPosting, saveImportedJobPosting, saveJobPosting, setSavedJobApplied } from "@/app/actions/job-postings";
import { JOB_POSTING_LIMITS, JOB_POSTING_MARKETS, type JobPostingInput, type JobPostingMarket } from "@/lib/job-posting-rules";

const input = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900";
const label = "grid min-w-0 gap-1 text-sm font-medium text-slate-800";
const button = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";

function Feedback({ state }: { state: { error?: string; notice?: string } }) {
  return (
    <>
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state.notice && <p role="status" className="text-sm text-emerald-700">{state.notice}</p>}
    </>
  );
}

export function JobPostingForm({ posting, suggestedRegion }: {
  posting?: JobPostingInput & { id: string };
  suggestedRegion?: JobPostingMarket;
}) {
  const [state, action, pending] = useActionState(saveJobPosting.bind(null, posting?.id ?? null), {});
  const regions = posting?.regions ?? (suggestedRegion ? [suggestedRegion] : []);
  // Reset the add form on success only; keep submitted values on validation errors.
  // React automatically resets uncontrolled action forms even on handled errors, so
  // inputs are controlled within a child keyed by the successful submission count.
  return <div className="mt-4"><PostingFields key={posting?.id ?? state.submission ?? 0}
    action={action} posting={posting} regions={regions} pending={pending} /><Feedback state={state} /></div>;
}

function PostingFields({ action, posting, regions, pending }: {
  action: (form: FormData) => void; posting?: JobPostingInput; regions: JobPostingMarket[]; pending: boolean;
}) {
  const [values, setValues] = useState({
    title: posting?.title ?? "",
    company: posting?.company ?? "",
    location: posting?.location ?? "",
    sourceUrl: posting?.sourceUrl ?? "",
    description: posting?.description ?? "",
  });
  const [markets, setMarkets] = useState(regions);
  function setValue(field: keyof typeof values, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }
  return (
    <form action={action} className="mb-2 grid gap-3 sm:grid-cols-2">
      <label className={label}>Job title <input className={input} name="title" value={values.title} onChange={(e) => setValue("title", e.target.value)} maxLength={JOB_POSTING_LIMITS.title} required /></label>
      <label className={label}>Company <input className={input} name="company" value={values.company} onChange={(e) => setValue("company", e.target.value)} maxLength={JOB_POSTING_LIMITS.company} required /></label>
      <label className={label}>Location (optional) <input className={input} name="location" value={values.location} onChange={(e) => setValue("location", e.target.value)} placeholder="e.g. Remote in the EU" maxLength={JOB_POSTING_LIMITS.location} /></label>
      <label className={label}>Original posting URL <input className={input} name="sourceUrl" type="url" value={values.sourceUrl} onChange={(e) => setValue("sourceUrl", e.target.value)} maxLength={JOB_POSTING_LIMITS.sourceUrl} required /></label>
      <fieldset className="min-w-0 space-y-2 sm:col-span-2">
        <legend className="text-sm font-medium text-slate-800">Regions (choose at least one)</legend>
        <div className="flex flex-wrap gap-3">
          {JOB_POSTING_MARKETS.map(({ id, label }) => (
            <label key={id} className="flex items-center gap-1.5 text-sm text-slate-700">
              <input type="checkbox" name="regions" value={id} checked={markets.includes(id)} onChange={(e) =>
                setMarkets((current) => e.target.checked ? [...current, id] : current.filter((value) => value !== id))} />{label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className={label + " sm:col-span-2"}>Job description (optional) <textarea className={input + " min-h-28"} name="description" rows={4} value={values.description} onChange={(e) => setValue("description", e.target.value)} maxLength={JOB_POSTING_LIMITS.description} /></label>
      <button type="submit" disabled={pending} className="justify-self-start rounded-lg bg-blue-800 px-3 py-2 text-sm font-medium text-white hover:bg-blue-900 disabled:opacity-50">
        {pending ? "Saving…" : posting ? "Save changes" : "Save posting"}
      </button>
    </form>
  );
}

export function SaveImportedPosting({ id }: { id: string }) {
  const [state, action, pending] = useActionState(saveImportedJobPosting.bind(null, id), {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <button type="submit" disabled={pending || !!state.notice} className={button}>{pending ? "Saving…" : state.notice ? "Saved" : "Save job"}</button>
      <Feedback state={state} />
    </form>
  );
}

export function JobAppliedControl({ id, saved, applied }: { id: string; saved: boolean; applied: boolean }) {
  const changeStatus = saved
    ? setSavedJobApplied.bind(null, id, !applied)
    : markImportedJobApplied.bind(null, id);
  const [state, action, pending] = useActionState(changeStatus, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      {applied && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-900">Applied</span>}
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Updating…" : applied ? "Undo applied" : "Mark as applied"}
      </button>
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
    </form>
  );
}

export function RemoveSavedPosting({ id }: { id: string }) {
  const [state, action, pending] = useActionState(removeSavedJobPosting.bind(null, id), {});
  return (
    <details className="text-sm">
      <summary className="w-fit cursor-pointer font-medium text-red-800 underline">Remove saved posting</summary>
      <form action={action} className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-slate-700">Remove this posting from your saved jobs?</span>
        <button type="submit" disabled={pending} className={button}>{pending ? "Removing…" : "Remove posting"}</button>
        <Feedback state={state} />
      </form>
    </details>
  );
}
