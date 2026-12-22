import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import type { ReactNode } from "react";
import { FollowUpForm } from "@/components/follow-ups/follow-up-form";
import { AppShell } from "@/components/layout/app-shell";
import { requireRenderSession } from "@/lib/auth-helpers";
import { applicationStatusStyle } from "@/lib/applications";
import { getFollowUpQueue } from "@/lib/follow-up-data";
import { FOLLOW_UP_TABS, followUpHref, parseFollowUpPage, parseFollowUpTab } from "@/lib/follow-up-rules";
import { STATUS_CONFIG } from "@/lib/status";
import { cn } from "@/lib/utils";

type Search = Promise<Record<string, string | string[] | undefined>>;

function single(value?: string | string[]) {
  return typeof value === "string" ? value : undefined;
}

function Card({ children }: { children: ReactNode }) {
  return <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">{children}</article>;
}

function RecordHeading({ company, role, profile }: {
  company: string; role: string; profile: { code: string; displayName: string };
}) {
  return (
    <>
      <h3 className="font-semibold text-slate-950">{company}</h3>
      <p className="text-sm text-slate-700">{role} · {profile.code} {profile.displayName}</p>
    </>
  );
}

function Pagination({ page, hasNext, href, label }: {
  page: number; hasNext: boolean; href: (page: number) => string; label: string;
}) {
  if (page === 1 && !hasNext) return null;
  const control = "rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium hover:bg-slate-50";
  return (
    <nav aria-label={label} className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      {page > 1 && <Link prefetch={false} href={href(page - 1)} className={control}>Previous</Link>}
      <span className="text-slate-700">Page {page}</span>
      {hasNext && <Link prefetch={false} href={href(page + 1)} className={control}>Next</Link>}
      {page > 2 && <Link prefetch={false} href={href(1)} className={control}>First page</Link>}
    </nav>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-600">{children}</p>;
}

function interviewHref(processId: string) {
  return "/interviews?" + new URLSearchParams({ processId }).toString();
}

export default async function FollowUpsPage({ searchParams }: { searchParams: Search }) {
  const [{ user }, query] = await Promise.all([requireRenderSession(), searchParams]);
  const tab = parseFollowUpTab(single(query.tab));
  const page = parseFollowUpPage(single(query.page));
  const interviewPage = tab === "missing" ? parseFollowUpPage(single(query.interviewPage)) : 1;
  const data = await getFollowUpQueue({ user, tab, page, interviewPage });
  const selectedTab = FOLLOW_UP_TABS.find((item) => item.id === tab)!;

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="space-y-2">
          <h1 className="text-2xl font-semibold text-slate-950">Follow-up queue</h1>
          <p className="text-sm text-slate-700">See what needs attention across the profiles you can access.</p>
          <p className="text-sm text-slate-600">
            Today is {data.todayKey} in {data.timeZone.replaceAll("_", " ")}. Interview times use this timezone;
            application deadlines are calendar dates, without a time of day.
          </p>
        </header>
        <nav aria-label="Follow-up queue views" className="flex flex-wrap gap-2">
          {FOLLOW_UP_TABS.map((item) => (
            <Link key={item.id} prefetch={false} href={followUpHref(item.id)}
              aria-current={tab === item.id ? "page" : undefined}
              className={cn("rounded-lg px-3 py-2 text-sm font-medium",
                tab === item.id ? "bg-blue-800 text-white" : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50")}>
              {item.label}
            </Link>
          ))}
        </nav>

        {tab !== "interviews" && (
          <section aria-labelledby="queue-applications" className="space-y-3">
            <h2 id="queue-applications" className="text-lg font-semibold text-slate-950">
              {tab === "missing" ? "Applications without a planned step" : selectedTab.label}
            </h2>
            <p className="text-sm text-slate-600">
              {tab === "missing"
                ? "Open applications without a next step. Saved, rejected, and withdrawn applications aren’t included."
                : tab === "due"
                  ? "Application follow-ups planned for today or earlier. Mark the current step done, or schedule the next one."
                  : "Application follow-ups planned after today."}
            </p>
            {data.applications.items.length === 0 && <Empty>No applications on this page.</Empty>}
            {data.applications.items.map((row) => {
              const due = row.followUpDueOn?.toISOString().slice(0, 10) ?? "";
              const revision = row.updatedAt.toISOString();
              const owner = due ? row.followUpOwner : row.owner;
              const appOwnerId = row.owner?.id;
              const preferredId = due ? row.followUpOwner?.id : appOwnerId;
              const formOwnerId = row.eligibleOwners.some((person) => person.id === preferredId)
                ? preferredId! : "";
              const status = applicationStatusStyle(row.status);
              return (
                <Card key={row.id}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><RecordHeading company={row.company} role={row.jobTitle} profile={row.profile} /></div>
                    <span className={cn("rounded-full px-2 py-1 text-xs font-medium", status.className)}>{status.label}</span>
                  </div>
                  <p className="mt-2 text-sm text-slate-700">
                    {due ? "Follow-up owner" : "Application owner"}: <strong>{owner?.name ?? "Unassigned"}</strong>
                    {" · "}Due: {due ? <time dateTime={due}>{due}</time> : "Not scheduled"}
                    {due && due < data.todayKey && <span className="ml-2 font-medium text-red-700">Overdue</span>}
                  </p>
                  {row.followUpNote && <p className="mt-1 break-words text-sm text-slate-800">{row.followUpNote}</p>}
                  {row.eligibleOwners.length > 0 && <FollowUpForm
                    key={JSON.stringify([row.id, revision, formOwnerId])}
                    applicationId={row.id} revision={revision} dueOn={due} note={row.followUpNote ?? ""}
                    ownerId={formOwnerId} owners={row.eligibleOwners}
                  />}
                </Card>
              );
            })}
            <Pagination page={page} hasNext={data.applications.hasNext} label="Application queue pages"
              href={(next) => followUpHref(tab, next, interviewPage)} />
          </section>
        )}

        {tab === "interviews" && (
          <section aria-labelledby="queue-interviews" className="space-y-3">
            <h2 id="queue-interviews" className="text-lg font-semibold text-slate-950">Upcoming interviews</h2>
            <p className="text-sm text-slate-600">Future interview rounds that are booked and still pending.</p>
            {data.rounds.items.length === 0 && <Empty>No upcoming interviews on this page.</Empty>}
            {data.rounds.items.map(({ id, startAt, process }) => (
              <Card key={id}>
                <RecordHeading company={process.companyName} role={process.jobTitle} profile={process.profile} />
                <p className="mt-2 text-sm text-slate-700">
                  Owner: <strong>{process.owner.name}</strong>{" · "}Scheduled for{" "}
                  <time dateTime={startAt.toISOString()}>{formatInTimeZone(startAt, data.timeZone, "EEE, MMM d, yyyy · h:mm a (xxx)")}</time>
                </p>
                <Link prefetch={false} href={interviewHref(process.id)} className="mt-2 inline-block text-sm font-medium text-blue-800 underline">Open interview</Link>
              </Card>
            ))}
            <Pagination page={page} hasNext={data.rounds.hasNext} label="Upcoming interview pages" href={(next) => followUpHref(tab, next)} />
          </section>
        )}

        {tab === "missing" && (
          <section aria-labelledby="queue-missing-interviews" className="space-y-3">
            <h2 id="queue-missing-interviews" className="text-lg font-semibold text-slate-950">Interviews without a booked next round</h2>
            <p className="text-sm text-slate-600">Processes marked Next step, Assessment, or Reschedule with no pending future round.</p>
            {data.missingInterviews.items.length === 0 && <Empty>No matching interviews on this page.</Empty>}
            {data.missingInterviews.items.map((process) => (
              <Card key={process.id}>
                <RecordHeading company={process.companyName} role={process.jobTitle} profile={process.profile} />
                <p className="mt-2 text-sm text-slate-700">
                  Owner: <strong>{process.owner.name}</strong> · {STATUS_CONFIG[process.status].label} · No round scheduled
                </p>
                <Link prefetch={false} href={interviewHref(process.id)} className="mt-2 inline-block text-sm font-medium text-blue-800 underline">Open interview</Link>
              </Card>
            ))}
            <Pagination page={interviewPage} hasNext={data.missingInterviews.hasNext} label="Unscheduled interview pages"
              href={(next) => followUpHref(tab, page, next)} />
          </section>
        )}
      </div>
    </AppShell>
  );
}
