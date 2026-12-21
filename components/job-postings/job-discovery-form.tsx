import Link from "next/link";
import { JOB_TYPES, MAX_JOB_SEARCH, PAY_PERIODS, isSalarySort, type JobDiscovery } from "@/lib/job-posting-discovery";
import { jobPostingsHref, type JobPostingMarket, type JobPostingView } from "@/lib/job-posting-rules";

const field = "w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900";
const label = "grid min-w-0 gap-1 text-sm font-medium text-slate-800";

export function JobDiscoveryForm({ view, region, discovery }: {
  view: JobPostingView; region?: JobPostingMarket; discovery: JobDiscovery;
}) {
  const { keyword, kind, age, applied, pay, sort, currency, period } = discovery;
  const dateLabel = view === "saved" ? "saved" : "posted";
  return (
    <form method="get" action="/job-postings" aria-label="Search and filter jobs"
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {view === "saved" && <input type="hidden" name="view" value="saved" />}
      {region && <input type="hidden" name="region" value={region} />}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={label + " sm:col-span-2"}>
          Search jobs
          <input type="search" name="q" defaultValue={keyword} maxLength={MAX_JOB_SEARCH} className={field}
            placeholder="Job title, company, location, or keywords" />
        </label>
        <label className={label}>
          Job type
          <select name="kind" defaultValue={kind ?? ""} className={field}>
            <option value="">All job types</option>
            {JOB_TYPES.map((type) => <option key={type}>{type}</option>)}
          </select>
        </label>
        <label className={label}>
          Date {dateLabel}
          <select name="age" defaultValue={age ?? ""} className={field}>
            <option value="">Any time</option>
            <option value="day">Past 24 hours</option>
            <option value="week">Past 7 days</option>
          </select>
        </label>
        <label className={label}>
          Sort by
          <select name="sort" defaultValue={sort} className={field}>
            <option value="newest">Newest {dateLabel} first</option>
            <option value="oldest">Oldest {dateLabel} first</option>
            <option value="salary-high">Salary: high to low</option>
            <option value="salary-low">Salary: low to high</option>
          </select>
        </label>
        <label className={label}>
          Salary currency
          <input name="currency" defaultValue={currency} list="job-salary-currencies" maxLength={3}
            pattern="[A-Za-z]{3}" className={field} aria-describedby="salary-sort-help" />
        </label>
        <datalist id="job-salary-currencies">
          {["USD", "EUR", "PHP", "GBP", "CAD", "AUD"].map((code) => <option key={code} value={code} />)}
        </datalist>
        <label className={label}>
          Salary period
          <select name="period" defaultValue={period} className={field} aria-describedby="salary-sort-help">
            {PAY_PERIODS.map((value) => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
          </select>
        </label>
        {view === "saved" && <label className={label}>
          Applied status
          <select name="applied" defaultValue={applied ?? ""} className={field}>
            <option value="">All statuses</option>
            <option value="yes">Applied</option>
            <option value="no">Not applied</option>
          </select>
        </label>}
      </div>
      <p className="text-sm text-slate-600" id="salary-sort-help">
        Salary sorting shows only jobs with pay listed in the selected currency and period. It uses the lower end of a range, or the only amount provided.
        {isSalarySort(sort) && <> Showing {currency} · {period}.</>}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="pay" value="listed" defaultChecked={pay} /> Only show jobs with pay listed
        </label>
        <button type="submit" className="rounded-lg bg-blue-800 px-3 py-2 text-sm font-medium text-white hover:bg-blue-900">Update results</button>
        <Link prefetch={false} href={jobPostingsHref(view, region)} className="text-sm font-medium text-blue-800 underline">Clear filters</Link>
      </div>
    </form>
  );
}
