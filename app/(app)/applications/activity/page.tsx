import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { AppShell } from "@/components/layout/app-shell";
import { requireRenderSession } from "@/lib/auth-helpers";
import { activityHref } from "@/lib/application-activity-navigation";
import { getApplicationActivity } from "@/lib/application-activity";
import { parseApplicationPage } from "@/lib/applications-data";
import { applicationStatusStyle } from "@/lib/applications";
import { countryFlag, shiftDateKey } from "@/lib/timezone";
import { cn } from "@/lib/utils";
import { ProfileActivitySelect } from "./profile-select";

type Search = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
const control = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 hover:bg-slate-50";
const label = "block text-xs font-medium text-slate-600";

function tickStep(peak: number) {
  const rough = Math.max(1, peak / 4);
  const power = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 5, 10].find((multiplier) => multiplier * power >= rough) ?? 10) * power;
}

export default async function ApplicationActivityPage({ searchParams }: { searchParams: Search }) {
  const [{ user }, query] = await Promise.all([requireRenderSession(), searchParams]);
  const data = await getApplicationActivity({
    userId: user.id, role: user.role, timeZone: user.timezone,
    profileId: first(query.profileId), date: first(query.date), hour: first(query.hour),
    page: parseApplicationPage(first(query.page)),
  });
  if (!data) notFound();

  const { profile, profiles, today, date, timeZone, hours, total, rows, selectedHour, visibleTotal } = data;
  const profileId = profile?.id;
  const peak = Math.max(0, ...hours.map(({ count }) => count));
  const busiest = hours.find(({ count }) => count === peak && peak > 0);
  const step = tickStep(peak);
  const ceiling = Math.max(1, Math.ceil(peak / step)) * step;
  const ticks = Array.from({ length: Math.round(ceiling / step) + 1 }, (_, index) => ceiling - index * step);
  const headingDate = formatInTimeZone(date + "T12:00:00Z", "UTC", "EEEE, MMMM d, yyyy");
  const hourCaption = selectedHour ? `${selectedHour.label}–${selectedHour.endLabel} (UTC${selectedHour.offset})` : null;

  return (
    <AppShell>
      <section className="mx-auto max-w-[86rem] space-y-4">
        <header className="space-y-2">
          <Link href={profileId ? `/applications?profileId=${encodeURIComponent(profileId)}` : "/applications"}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-800 hover:underline">
            <ArrowLeft className="size-4" aria-hidden="true" /> Back to Applications
          </Link>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Hourly application activity</h1>
            <p className="mt-1 text-sm text-slate-600">See when applications were recorded for one profile.</p>
          </div>
        </header>

        {!profile ? <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-700">No profiles are available to report on.</p> : <>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <form key={profile.id + ":" + date} action="/applications/activity" method="get" className="flex flex-wrap items-end gap-3">
              <div className="min-w-[13rem] flex-1 sm:max-w-xs">
                <label htmlFor="activity-profile" className={label}>Profile</label>
                <ProfileActivitySelect defaultValue={profile.id} reportDate={date} className={cn(control, "mt-1 w-full")}>
                  {profiles.map((entry) => <option key={entry.id} value={entry.id}>{countryFlag(entry.country)} {entry.code} · {entry.displayName}</option>)}
                </ProfileActivitySelect>
              </div>
              <div>
                <label htmlFor="activity-date" className={label}>Date</label>
                <input id="activity-date" type="date" name="date" defaultValue={date} min="1900-01-01" max="2199-12-31" required className={cn(control, "mt-1")} />
              </div>
              <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">View day</button>
              <nav className="flex flex-wrap gap-1.5" aria-label="Change activity day">
                <Link prefetch={false} aria-label="Previous day" href={activityHref({ profileId, date: shiftDateKey(date, -1) })} className={control}><ChevronLeft className="size-4" aria-hidden="true" /></Link>
                <Link prefetch={false} aria-current={date === today ? "date" : undefined} href={activityHref({ profileId })} className={control}>Today</Link>
                <Link prefetch={false} aria-label="Next day" href={activityHref({ profileId, date: shiftDateKey(date, 1) })} className={control}><ChevronRight className="size-4" aria-hidden="true" /></Link>
              </nav>
            </form>
            <p className="mt-3 text-xs text-slate-600">Timezone: <span className="font-semibold">{timeZone.replaceAll("_", " ")}</span>. <Link href="/settings" className="text-blue-800 underline">Change in Settings</Link>.</p>
            {data.invalidDate && <p className="mt-2 text-sm text-amber-900" role="status">That date is invalid. Showing today instead.</p>}
          </div>

          <figure className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <figcaption className="flex flex-wrap justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-950">Applications per hour</h2>
                <p className="mt-0.5 text-sm text-slate-600">{profile.displayName} · {headingDate}</p>
              </div>
              <div className="flex gap-2">
                <div className="rounded-xl bg-blue-50 px-3 py-2">
                  <div className="text-xs font-medium text-blue-800">Daily total</div>
                  <div className="text-xl font-semibold text-slate-950">{total}</div>
                </div>
                <div className="rounded-xl bg-slate-100 px-3 py-2">
                  <div className="text-xs font-medium text-slate-600">Busiest hour</div>
                  <div className="text-sm font-semibold text-slate-950">{busiest ? `${busiest.label} · ${peak}` : "None"}</div>
                </div>
              </div>
            </figcaption>

            {hours.length > 0 ? <div className="mt-4 overflow-x-auto pb-2">
              <div className="flex min-w-[660px] gap-2">
                <div className="relative mt-2 h-48 w-7 shrink-0 text-right text-[11px] text-slate-600" aria-hidden="true">
                  {ticks.map((tick) => <span className="absolute right-0 -translate-y-1/2" key={tick} style={{ top: `${(1 - tick / ceiling) * 100}%` }}>{tick}</span>)}
                </div>
                <div className="relative mt-2 flex-1">
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-48" aria-hidden="true">
                    {ticks.map((tick) => <span key={tick} className="absolute inset-x-0 border-t border-slate-200" style={{ top: `${(1 - tick / ceiling) * 100}%` }} />)}
                  </div>
                  <div className="relative grid h-48 gap-0.5" style={{ gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))` }}>
                    {hours.map((hour) => {
                      const details = `${hour.label} to ${hour.endLabel} (UTC${hour.offset} at start): ${hour.count} ${hour.count === 1 ? "application" : "applications"}`;
                      const active = selectedHour?.index === hour.index;
                      return <Link key={hour.start.toISOString()} prefetch={false} href={activityHref({ profileId, date, hour: hour.index })}
                        aria-label={details} title={details} aria-current={active ? "true" : undefined}
                        className={cn("group relative flex min-w-0 items-end justify-center rounded-t px-0.5 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-800", active && "bg-blue-100")}>
                        <span className={cn("w-full max-w-9 rounded-t-sm transition-colors", hour.count ? "bg-blue-600 group-hover:bg-blue-800" : "bg-slate-300", active && hour.count > 0 && "bg-blue-800")}
                          aria-hidden="true" style={{ height: hour.count ? `max(3px, ${hour.count / ceiling * 100}%)` : "2px" }} />
                      </Link>;
                    })}
                  </div>
                  <div aria-hidden="true" className="grid gap-0.5 pt-1.5 text-center text-[10px] font-medium text-slate-600"
                    style={{ gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))` }}>
                    {hours.map((hour) => <span key={hour.index}>{hour.index % 3 === 0 || hour.index === hours.length - 1 ? hour.clock : ""}</span>)}
                  </div>
                </div>
              </div>
            </div> : null}
            <p className="mt-2 text-xs text-slate-600">Select an hour to see its applications. Counts use the time each record was added, matching the Applications date filter.{hours.length !== 24 ? " The number of hours reflects the selected local day." : ""}</p>
          </figure>

          <section aria-labelledby="hourly-application-detail" className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 p-4">
              <div>
                <h2 id="hourly-application-detail" className="font-semibold text-slate-950">{hourCaption ?? "All applications for this day"}</h2>
                <p className="text-xs text-slate-600">
                  {rows.length ? `Showing ${data.firstRow}–${data.firstRow + rows.length - 1} of ${visibleTotal}` : "No applications were recorded for this selection."}
                </p>
              </div>
              {selectedHour && <Link prefetch={false} href={activityHref({ profileId, date })} className={control}>Show whole day</Link>}
            </div>
            {rows.length > 0 && <div className="overflow-x-auto border-t border-slate-200">
              <table className="min-w-[490px] w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr><th scope="col" className="px-4 py-3">Recorded at</th><th scope="col" className="px-4 py-3">Company and role</th><th scope="col" className="px-4 py-3">Status</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row) => {
                    const status = applicationStatusStyle(row.status);
                    return <tr key={row.id}>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600"><time dateTime={row.createdAt.toISOString()}>{row.timestamp}</time></td>
                      <td className="px-4 py-3"><span className="block font-semibold text-slate-950">{row.company}</span><span className="text-xs text-slate-600">{row.jobTitle}</span></td>
                      <td className="px-4 py-3"><span className={cn("rounded-full px-2 py-1 text-xs font-medium", status.className)}>{status.label}</span></td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>}
            {data.pageCount > 1 && <nav aria-label="Activity results pagination" className="flex flex-wrap items-center gap-2 border-t border-slate-100 p-3 text-sm">
              {data.page > 1 && <Link prefetch={false} href={activityHref({ profileId, date, hour: selectedHour?.index, page: data.page - 1 })} className={control}>Previous page</Link>}
              <span className="text-slate-600">Page {data.page} of {data.pageCount}</span>
              {data.page < data.pageCount && <Link prefetch={false} href={activityHref({ profileId, date, hour: selectedHour?.index, page: data.page + 1 })} className={control}>Next page</Link>}
            </nav>}
          </section>
        </>}
      </section>
    </AppShell>
  );
}
