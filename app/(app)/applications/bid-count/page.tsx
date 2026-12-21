import Link from "next/link";
import { notFound } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { AppShell } from "@/components/layout/app-shell";
import { applicationStatusStyle } from "@/lib/applications";
import { requireRenderSession } from "@/lib/auth-helpers";
import { bidCountHref, getCountedDailyBidApplications } from "@/lib/daily-bid-alerts";
import { cn } from "@/lib/utils";

type Search = Promise<Record<string, string | string[] | undefined>>;
const field = (value: string | string[] | undefined) => typeof value === "string" ? value : "";
const control = "rounded-lg border border-slate-300 px-3 py-2 font-medium hover:bg-slate-50";

export default async function BidCountPage({ searchParams }: { searchParams: Search }) {
  const [{ user }, query] = await Promise.all([requireRenderSession(), searchParams]);
  const scope = { profileId: field(query.profileId), memberId: field(query.memberId), date: field(query.date) };
  const page = field(query.page);
  const data = await getCountedDailyBidApplications({
    ...scope, userId: user.id, role: user.role, page: /^\d+$/.test(page) ? Number(page) : 1, now: new Date(),
  });
  if (!data) notFound();

  const { profile, timeZone, target, total, rows } = data;
  return (
    <AppShell>
      <section className="mx-auto max-w-5xl space-y-4">
        <Link prefetch={false} href={`/applications?profileId=${encodeURIComponent(scope.profileId)}`}
          className="text-sm font-medium text-blue-800 underline">Back to Applications</Link>
        <header className="space-y-2">
          <h1 className="text-2xl font-semibold text-slate-950">Counted applications</h1>
          <p className="text-sm text-slate-700">
            {profile.code} · {profile.displayName} · {user.id === scope.memberId ? "You" : data.memberName}
          </p>
          <p className="text-sm text-slate-700">
            Date: <time dateTime={scope.date} className="font-semibold">{scope.date}</time>
            {" · "}Profile timezone: <span className="font-semibold">{timeZone}</span>
          </p>
          <p className="text-lg font-semibold text-slate-950">{total} of {target} applications counted</p>
          <p className="text-sm text-slate-600">
            All statuses count for this member and profile. We use the application time, or the time the record was created if no application time was set.
            The regular Applications date filter uses record creation time, so that total can differ.
          </p>
        </header>

        <section aria-label="Counted results" className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          {!rows.length ? <p className="p-4 text-sm text-slate-700">No applications counted for this member, profile, and date.</p> : <>
            <p className="p-4 text-sm text-slate-700">
              Showing {data.firstRow + 1}–{data.firstRow + rows.length} of {total}
            </p>
            <div className="overflow-x-auto border-t border-slate-200">
              <table className="w-full min-w-[35rem] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-700">
                  <tr><th scope="col" className="px-4 py-3">Time counted</th><th scope="col" className="px-4 py-3">Company and role</th><th scope="col" className="px-4 py-3">Status</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row) => {
                    const countedAt = row.appliedAt ?? row.createdAt;
                    const status = applicationStatusStyle(row.status);
                    return (
                      <tr key={row.id}>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                          <time dateTime={countedAt.toISOString()}>{formatInTimeZone(countedAt, timeZone, "h:mm a (xxx)")}</time>
                          <span className="block text-xs text-slate-600">{row.appliedAt ? "Application time" : "Record creation time"}</span>
                        </td>
                        <td className="px-4 py-3"><span className="block font-semibold text-slate-950">{row.company}</span><span className="text-xs text-slate-600">{row.jobTitle}</span></td>
                        <td className="px-4 py-3"><span className={cn("rounded-full px-2 py-1 text-xs font-medium", status.className)}>{status.label}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>}
          {data.pageCount > 1 && <nav aria-label="Counted applications pages" className="flex flex-wrap items-center gap-2 border-t border-slate-100 p-3 text-sm">
            {data.page > 1 && <Link prefetch={false} href={bidCountHref({ ...scope, page: data.page - 1 })} className={control}>Previous page</Link>}
            <span>Page {data.page} of {data.pageCount}</span>
            {data.page < data.pageCount && <Link prefetch={false} href={bidCountHref({ ...scope, page: data.page + 1 })} className={control}>Next page</Link>}
          </nav>}
        </section>
      </section>
    </AppShell>
  );
}
