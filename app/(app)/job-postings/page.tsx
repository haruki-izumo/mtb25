import Link from "next/link";
import { after } from "next/server";
import { AppShell } from "@/components/layout/app-shell";
import { FirstJobFeedRefresh } from "@/components/job-postings/first-feed-refresh";
import { JobDiscoveryForm } from "@/components/job-postings/job-discovery-form";
import { JobAppliedControl, JobPostingForm, RemoveSavedPosting, SaveImportedPosting } from "@/components/job-postings/job-posting-form";
import { formatJobSalary, jobDiscoveryConditions, jobDiscoveryParams, readJobDiscovery } from "@/lib/job-posting-discovery";
import { requireRenderSession } from "@/lib/auth-helpers";
import {
  JOB_POSTING_FEED_SOURCE, JOB_POSTING_MARKETS, JOB_POSTING_PAGE_SIZE,
  getJobPostingPagination, jobPostingsHref, normalizeJobPostingUrl, parseJobPostingMarket, parseJobPostingPage, parseJobPostingView,
  type JobPostingMarket, type JobPostingView,
} from "@/lib/job-posting-rules";
import { jobPostingFeedTimes, syncJobPostings } from "@/lib/job-posting-sync";
import { prisma } from "@/lib/prisma";
import { cn } from "@/lib/utils";

const filter = "rounded-lg px-3 py-2 text-sm font-medium";
const active = "bg-blue-800 text-white";
const inactive = "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50";
const panel = "rounded-xl border border-slate-200 bg-white p-4 shadow-sm";

type Query = Promise<Record<string, string | string[] | undefined>>;

export default async function JobPostingsPage({ searchParams }: { searchParams: Query }) {
  const [{ user }, query] = await Promise.all([requireRenderSession(), searchParams]);
  const view = parseJobPostingView(query.view);
  const region = parseJobPostingMarket(query.region);
  const requestedPage = parseJobPostingPage(query.page);
  const discovery = readJobDiscovery(query, view);
  const filterParams = jobDiscoveryParams(discovery);
  const now = new Date();
  const conditions = jobDiscoveryConditions(discovery, now);
  const regionWhere = region ? { regions: { has: region } } : {};
  const filterValues = [{ id: undefined, label: "All regions" }, ...JOB_POSTING_MARKETS];
  const { freshSince, refreshBefore } = jobPostingFeedTimes(now);
  const savedWhere = { ownerId: user.id, ...regionWhere, ...conditions.saved };
  const importedWhere = { source: JOB_POSTING_FEED_SOURCE, lastSeenAt: { gte: freshSince }, ...regionWhere, ...conditions.imported };
  const [total, feed] = await Promise.all([
    view === "saved" ? prisma.savedJobPosting.count({ where: savedWhere })
      : prisma.importedJobPosting.count({ where: importedWhere }),
    view === "feed" ? prisma.jobPostingFeedSync.findUnique({ where: { source: JOB_POSTING_FEED_SOURCE } }) : null,
  ]);
  const { page, totalPages, skip } = getJobPostingPagination(total, requestedPage);
  const paging = { skip, take: JOB_POSTING_PAGE_SIZE };
  const visible = total === 0 ? [] : view === "saved"
    ? await prisma.savedJobPosting.findMany({
      where: savedWhere, orderBy: conditions.savedOrder, ...paging,
    })
    : await prisma.importedJobPosting.findMany({
      where: importedWhere,
      orderBy: conditions.importedOrder, ...paging,
    });
  if (view === "feed" && (!feed || feed.lastAttemptAt <= refreshBefore)) {
    after(async () => {
      try {
        await syncJobPostings();
      } catch {
        console.error("[job-posting-sync] Could not refresh the job posting feed.");
      }
    });
  }
  const feedUrls = view === "feed"
    ? visible.flatMap(({ sourceUrl }) => normalizeJobPostingUrl(sourceUrl) ?? [])
    : [];
  const privateFeedCopies = feedUrls.length ? await prisma.savedJobPosting.findMany({
    where: { ownerId: user.id, sourceUrl: { in: feedUrls } },
    select: { id: true, sourceUrl: true, markedAppliedAt: true },
  }) : [];
  const copyByUrl = new Map(privateFeedCopies.map((posting) => [posting.sourceUrl, posting]));

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="space-y-2">
          <h1 className="text-2xl font-semibold text-slate-950">Job Postings</h1>
          <p className="text-sm text-slate-700">Find and save jobs in the United States, European Union, and Philippines. Applied status is private and does not submit or count an application.</p>
        </header>
        <nav className="flex flex-wrap gap-2" aria-label="Job posting views">
          <Link className={cn(filter, view === "feed" ? active : inactive)} aria-current={view === "feed" ? "page" : undefined} href={jobPostingsHref("feed", region, 1, jobDiscoveryParams({ ...discovery, applied: undefined }))} prefetch={false}>Job feed</Link>
          <Link className={cn(filter, view === "saved" ? active : inactive)} aria-current={view === "saved" ? "page" : undefined} href={jobPostingsHref("saved", region, 1, filterParams)} prefetch={false}>My saved jobs</Link>
        </nav>
        {view === "saved" ? (
          <details className={panel}>
            <summary className="w-fit cursor-pointer font-semibold text-slate-950">Add a posting by link</summary>
            <p className="mt-2 text-sm text-slate-600">These postings are private to your account. Paste the details you want to keep; the app won’t open the link for you.</p>
            <JobPostingForm suggestedRegion={region} />
          </details>
        ) : (
          <p className="text-sm text-slate-700">
            Remote job listings via <a href="https://jobicy.com" target="_blank" rel="noopener noreferrer" className="font-medium text-blue-800 underline">Jobicy</a>.
            {" "}{feed?.lastSuccessAt ? <>Last refreshed <time dateTime={feed.lastSuccessAt.toISOString()}>{feed.lastSuccessAt.toISOString().slice(0, 10)} UTC</time>.</> : "Waiting for the first successful import."}
            {" "}Region labels come from the source; check the original posting for eligibility and availability.
          </p>
        )}
        {view === "feed" && !feed?.lastSuccessAt && <FirstJobFeedRefresh />}
        <nav className="flex flex-wrap gap-2" aria-label="Filter job postings by region">
          {filterValues.map(({ id, label }) =>
            <Link key={id ?? "all"} href={jobPostingsHref(view, id, 1, filterParams)} aria-current={region === id ? "page" : undefined}
              className={cn(filter, region === id ? active : inactive)} prefetch={false}>{label}</Link>
          )}
        </nav>
        <JobDiscoveryForm key={JSON.stringify([view, region, filterParams])} view={view} region={region} discovery={discovery} />
        <section className="space-y-3" aria-labelledby="job-posting-results">
          <h2 id="job-posting-results" className="text-lg font-semibold text-slate-950">{view === "saved" ? "My saved jobs" : "Recent job listings"}</h2>
          <JobPostingPagination view={view} region={region} page={page} totalPages={totalPages} filters={filterParams} />
          {visible.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-600">
            {view === "saved" ? "No saved jobs in this view." : "No recently imported jobs match this view."}
          </p>}
          {visible.map((posting) => {
            const sourceUrl = normalizeJobPostingUrl(posting.sourceUrl);
            const copy = "markedAppliedAt" in posting ? posting : copyByUrl.get(sourceUrl ?? "");
            const applied = !!copy?.markedAppliedAt;
            const date = "publishedAt" in posting ? posting.publishedAt : posting.createdAt;
            return (
              <article key={posting.id} className={cn(panel, "min-w-0 space-y-3 [overflow-wrap:anywhere]")}>
                <div>
                  <h3 className="text-base font-semibold text-slate-950">{posting.title}</h3>
                  <p className="text-sm text-slate-700">{posting.company}{posting.location ? " · " + posting.location : ""}</p>
                </div>
                <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-slate-700">
                  <span>{formatJobSalary(posting)}</span>
                  {posting.jobTypes.length > 0 && <span>{posting.jobTypes.join(", ")}</span>}
                  {date && <span>{view === "saved" ? "Saved" : "Posted"}{" "}
                    <time dateTime={date.toISOString()}>{date.toISOString().slice(0, 10)} UTC</time>
                  </span>}
                </p>
                <ul className="flex flex-wrap gap-2" aria-label="Regions">
                  {JOB_POSTING_MARKETS.filter(({ id }) => posting.regions.includes(id)).map(({ id, label }) =>
                    <li key={id} className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-950">{label}</li>
                  )}
                </ul>
                {posting.description && <details>
                  <summary className="w-fit cursor-pointer text-sm font-medium text-slate-800 underline">Job description</summary>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{posting.description}</p>
                </details>}
                {sourceUrl && <a className="block w-fit text-sm font-medium text-blue-800 underline" href={sourceUrl}
                  target="_blank" rel="noopener noreferrer">Open original posting ({new URL(sourceUrl).hostname})</a>}
                <JobAppliedControl key={`${copy?.id ?? posting.id}:${applied}`}
                  id={copy?.id ?? posting.id} saved={!!copy} applied={applied} />
                {view === "saved" ? <>
                  <details className="text-sm">
                    <summary className="w-fit cursor-pointer font-medium text-blue-800 underline">Edit saved posting</summary>
                    <JobPostingForm posting={posting} />
                  </details>
                  <RemoveSavedPosting id={posting.id} />
                </> : copy ? <p className="text-sm text-slate-600">Saved to My saved jobs</p> : <SaveImportedPosting id={posting.id} />}
              </article>
            );
          })}
        </section>
        {totalPages > 1 && <JobPostingPagination view={view} region={region} page={page} totalPages={totalPages} filters={filterParams} bottom />}
      </div>
    </AppShell>
  );
}

function JobPostingPagination({ view, region, page, totalPages, filters, bottom = false }: {
  view: JobPostingView; region?: JobPostingMarket; page: number; totalPages: number; filters: Record<string, string>; bottom?: boolean;
}) {
  if (!totalPages) return <p className="text-sm text-slate-700">0 pages</p>;

  return (
    <nav aria-label={bottom ? "Job posting pages, bottom" : "Job posting pages"} className="flex flex-wrap items-center gap-2 text-sm">
      {page > 1 && <Link className={cn(filter, inactive)} href={jobPostingsHref(view, region, page - 1, filters)} prefetch={false}>Previous</Link>}
      <span className="text-slate-700">Page {page} of {totalPages}</span>
      {page < totalPages && <Link className={cn(filter, inactive)} href={jobPostingsHref(view, region, page + 1, filters)} prefetch={false}>Next</Link>}
      <form key={`${view}:${region ?? ""}:${page}`} action="/job-postings" method="get" className="flex flex-wrap items-center gap-2">
        {view === "saved" && <input type="hidden" name="view" value="saved" />}
        {region && <input type="hidden" name="region" value={region} />}
        {Object.entries(filters).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <label className="flex items-center gap-2 text-slate-700">
          Go to page
          <input type="number" name="page" min={1} max={totalPages} step={1} defaultValue={page} required
            className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-2 text-slate-900" />
        </label>
        <button type="submit" className={cn(filter, inactive)}>Go</button>
      </form>
    </nav>
  );
}
