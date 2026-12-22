"use client";

import { ArrowRight, BriefcaseBusiness, ExternalLink, MapPin } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type Card = {
  id: string;
  type: "feed" | "saved";
  title: string;
  company: string;
  location: string;
  summary: string;
  sourceUrl: string | null;
  source?: string;
  regions: string[];
  types: string[];
  compensation: string;
  date: string | null;
};

function FullDescription({ id, type, summary }: Pick<Card, "id" | "type" | "summary">) {
  const [detail, setDetail] = useState<{ text: string; isExcerpt: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ id, type });
    fetch("/api/job-postings/description?" + query, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Description unavailable");
        const data = await response.json() as { text: string; isExcerpt: boolean };
        if (!controller.signal.aborted) setDetail(data);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id, type, attempt]);

  const text = detail?.text || summary;
  return (
    <section aria-label="Job description" className="space-y-3">
      <h3 className="text-sm font-semibold text-slate-950">Job description</h3>
      {!detail && !failed && <p role="status" className="text-sm text-slate-600">Loading description…</p>}
      {failed && <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
        <p>Couldn’t load the full description. You can try again or open the original posting.</p>
        <button type="button" className="font-medium text-blue-800 underline" onClick={() => {
          setFailed(false);
          setAttempt((previous) => previous + 1);
        }}>Retry</button>
      </div>}
      {detail?.isExcerpt && text && <p className="text-sm text-slate-600">Only a summary is available here. Open the original posting for the full listing.</p>}
      {text ? <p className="whitespace-pre-wrap break-words leading-6 text-slate-800">{text}</p>
        : detail && <p className="text-slate-600">No description is available here. Check the original posting for details.</p>}
    </section>
  );
}

export function JobPostingCard({ data, actions, savedActions }: { data: Card; actions: ReactNode; savedActions?: ReactNode }) {
  const { id, type, title, company, location, summary, sourceUrl, regions, types, compensation, date, source } = data;
  return (
    <article aria-label={title} className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md [overflow-wrap:anywhere]">
      <Dialog>
        <DialogTrigger aria-label={`View details for ${title}`}
          className="flex w-full flex-1 flex-col gap-3 p-4 text-left outline-none hover:bg-slate-50/80 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-700 sm:p-5">
          <span className="flex w-full items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-blue-100 bg-blue-50 text-blue-800">
              <BriefcaseBusiness aria-hidden="true" className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 block text-base font-semibold leading-snug text-slate-950">{title}</span>
              <span className="mt-1 line-clamp-1 block text-sm text-slate-700">{company}</span>
            </span>
            <ArrowRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-blue-800 transition-transform group-hover:translate-x-0.5" />
          </span>
          {location && <span className="flex max-w-full items-start gap-1.5 text-sm text-slate-700">
            <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-slate-500" />
            <span className="line-clamp-2">{location}</span>
          </span>}
          <span className="flex flex-wrap gap-1.5 text-xs font-medium">
            {regions.map((region) => <span key={region} className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-950">{region}</span>)}
            {source && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-800">{source}</span>}
            {types.map((kind) => <span key={kind} className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-800">{kind}</span>)}
          </span>
          {summary && <span className="line-clamp-2 text-sm leading-5 text-slate-600">{summary}</span>}
          <span className="mt-auto flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-1 text-xs">
            <span className="font-semibold text-slate-800">{compensation}</span>
            {date && <time dateTime={date} className="text-slate-600">{type === "saved" ? "Saved" : "Posted"} {date.slice(0, 10)} UTC</time>}
          </span>
        </DialogTrigger>
        <DialogContent className="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-2xl">
          <DialogHeader className="border-b border-slate-200 p-5 pr-12">
            <DialogTitle className="break-words text-xl font-semibold leading-snug text-slate-950">{title}</DialogTitle>
            <DialogDescription>{[company, location, compensation, source].filter(Boolean).join(" · ")}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto overscroll-contain break-words px-5 py-4">
            <FullDescription key={`${type}:${id}:${summary}`} id={id} type={type} summary={summary} />
            {savedActions && <div className="mt-5 grid gap-2 border-t border-slate-200 pt-4">{savedActions}</div>}
          </div>
          {sourceUrl && <div className="flex justify-end border-t border-slate-200 px-5 py-3">
            <a href={sourceUrl} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg bg-blue-800 px-3 py-2 text-sm font-medium text-white hover:bg-blue-900">
              Open original posting <ExternalLink aria-hidden="true" className="size-4" />
            </a>
          </div>}
        </DialogContent>
      </Dialog>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-t border-slate-200 bg-slate-50/75 px-4 py-3 sm:px-5">
        {actions}
      </div>
    </article>
  );
}
