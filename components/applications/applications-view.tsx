"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChartNoAxesColumn, ExternalLink, FileText } from "lucide-react";
import type { ApplicationStatus } from "@prisma/client";
import { updateApplicationStatus, updateApplicationSubmission } from "@/app/actions/applications";
import {
  APPLICATION_STATUSES,
  applicationStatusStyle,
} from "@/lib/applications";
import { applicationsHref } from "@/lib/applications-navigation";
import { activityHref } from "@/lib/application-activity-navigation";
import { countryFlag } from "@/lib/timezone";
import { cn } from "@/lib/utils";

type ProfileOption = {
  id: string;
  code: string;
  displayName: string;
  country: string;
  applicationCount: number;
};

type ApplicationRow = {
  id: string;
  company: string;
  jobTitle: string;
  url: string | null;
  status: ApplicationStatus;
  submitted: boolean;
  submittedWhenLabel: string | null;
  canRecordSubmission: boolean;
  mode: string | null;
  resumeTemplate: string | null;
  resumePdfUrl: string | null;
  coverPdfUrl: string | null;
  whenLabel: string;
  profile: {
    id: string;
    code: string;
    displayName: string;
    country: string;
  };
  ownerName: string | null;
};

export function ApplicationsView({
  applications,
  totalCount,
  page,
  pageCount,
  firstRow,
  timeZone,
  profileId,
  readOnly,
}: {
  applications: ApplicationRow[];
  totalCount: number;
  page: number;
  pageCount: number;
  firstRow: number;
  timeZone: string;
  profileId: string | null;
  readOnly: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function push(next: Record<string, string | null>) {
    startTransition(() => {
      router.push(applicationsHref(searchParams.toString(), next));
    });
  }

  function run(
    action: () => Promise<{ ok: true } | { ok: false; error: string }>,
  ) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  const range = searchParams.get("range") || "all";

  return (
    <div className={cn("space-y-4", pending && "opacity-70")}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Applications</h1>
          <p className="text-sm text-slate-500">
            {totalCount} from the resume extension
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <Link href={activityHref({ profileId })} prefetch={false}
          className="inline-flex h-9 items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 text-sm font-semibold text-blue-800 hover:bg-blue-100">
          <ChartNoAxesColumn aria-hidden="true" className="size-4" /> Hourly activity
        </Link>
        <input
          key={searchParams.get("q") || ""}
          type="search"
          placeholder="Search company or role…"
          defaultValue={searchParams.get("q") ?? ""}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              push({ q: (e.target as HTMLInputElement).value || null });
            }
          }}
          className="h-9 min-w-[220px] rounded-xl border border-slate-200 bg-white px-3 text-sm"
        />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-1">
          {(
            [
              ["all", "All time"],
              ["today", "Today"],
              ["yesterday", "Yesterday"],
              ["week", "This week"],
              ["month", "This month"],
              ["custom", "Custom"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() =>
                push({
                  range: id === "all" ? null : id,
                  ...(id === "custom"
                    ? {}
                    : { from: null, to: null }),
                })
              }
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-medium transition",
                range === id
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-800",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {range === "custom" ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-500">
              From
              <input
                type="date"
                value={searchParams.get("from") ?? ""}
                onChange={(e) =>
                  push({
                    range: "custom",
                    from: e.target.value || null,
                  })
                }
                className="h-9 rounded-xl border border-slate-200 bg-white px-2 text-sm text-slate-800"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-500">
              To
              <input
                type="date"
                value={searchParams.get("to") ?? ""}
                onChange={(e) =>
                  push({
                    range: "custom",
                    to: e.target.value || null,
                  })
                }
                className="h-9 rounded-xl border border-slate-200 bg-white px-2 text-sm text-slate-800"
              />
            </label>
          </div>
        ) : null}
      </div>

      <p className="text-sm text-slate-600">
        Date filters and times use{" "}
        <span className="font-medium text-slate-900">
          {timeZone.replaceAll("_", " ")}
        </span>
        .{" "}
        <Link
          href="/settings"
          className="underline underline-offset-2 hover:text-slate-900"
        >
          Change timezone in Settings
        </Link>
      </p>

      <p className="text-sm text-slate-600">
        Daily bid targets count confirmed submissions, not generated résumés.
        Use the listed time only if that’s when you actually sent the application.
      </p>

      {error ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
          {error}
        </p>
      ) : null}

      {applications.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">
          No applications match these filters. Generations from the resume
          extension show up here for each profile.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">When</th>
                <th className="px-4 py-3">Profile</th>
                <th className="px-4 py-3">Company / role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Submission</th>
                <th className="px-4 py-3">Files</th>
              </tr>
            </thead>
            <tbody>
              {applications.map((row) => {
                const style = applicationStatusStyle(row.status);
                return (
                  <tr key={row.id} className="border-t border-slate-100 align-top">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                      <p>{row.whenLabel}</p>
                      {row.ownerName ? (
                        <p className="mt-1 text-xs text-slate-400">
                          {row.ownerName}
                        </p>
                      ) : null}
                      {row.mode ? (
                        <p className="mt-1 text-xs uppercase text-slate-400">
                          {row.mode}
                          {row.resumeTemplate ? ` · ${row.resumeTemplate}` : ""}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-800">
                      {countryFlag(row.profile.country)} {row.profile.code}.
                      {row.profile.displayName}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{row.company}</p>
                      <p className="text-slate-600">{row.jobTitle}</p>
                      {row.url ? (
                        <a
                          href={row.url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
                        >
                          <ExternalLink className="size-3" />
                          Job link
                        </a>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      {readOnly ? (
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold",
                            style.className,
                          )}
                        >
                          {style.label}
                        </span>
                      ) : (
                        <select
                          value={row.status}
                          disabled={pending}
                          onChange={(e) => {
                            const status = e.target.value as ApplicationStatus;
                            run(() =>
                              updateApplicationStatus({
                                applicationId: row.id,
                                status,
                              }),
                            );
                          }}
                          className={cn(
                            "h-8 rounded-full border border-slate-200 px-2 text-xs font-semibold",
                            style.className,
                          )}
                        >
                          {APPLICATION_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {applicationStatusStyle(status).label}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className={row.submitted ? "font-medium text-green-700" : "text-slate-500"}>
                        {row.submitted ? "Confirmed" : "Not confirmed"}
                      </p>
                      {row.submitted && row.submittedWhenLabel ? (
                        <p className="mt-1 whitespace-nowrap text-xs text-slate-500">
                          {row.submittedWhenLabel}
                        </p>
                      ) : null}
                      {row.canRecordSubmission ? (
                        <div className="mt-1 flex flex-col items-start gap-1 whitespace-nowrap text-xs">
                          {row.submitted ? (
                            <button
                              type="button"
                              disabled={pending}
                              aria-label={`Undo submission confirmation for ${row.company} ${row.jobTitle}`}
                              className="text-slate-600 underline underline-offset-2"
                              onClick={() => run(() => updateApplicationSubmission({
                                applicationId: row.id, action: "undo",
                              }))}
                            >
                              Undo confirmation
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={pending}
                                aria-label={`Confirm sent now for ${row.company} ${row.jobTitle}`}
                                className="font-medium text-blue-700 underline underline-offset-2"
                                onClick={() => run(() => updateApplicationSubmission({
                                  applicationId: row.id, action: "confirm-now",
                                }))}
                              >
                                Confirm sent now
                              </button>
                              <button
                                type="button"
                                disabled={pending}
                                aria-label={`Confirm sent at listed time for ${row.company} ${row.jobTitle}`}
                                className="text-slate-600 underline underline-offset-2"
                                onClick={() => run(() => updateApplicationSubmission({
                                  applicationId: row.id, action: "confirm-listed",
                                }))}
                              >
                                Confirm at listed time
                              </button>
                            </>
                          )}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        {row.resumePdfUrl ? (
                          <a
                            href={row.resumePdfUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
                          >
                            <FileText className="size-3" />
                            Resume
                          </a>
                        ) : null}
                        {row.coverPdfUrl ? (
                          <a
                            href={row.coverPdfUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
                          >
                            <FileText className="size-3" />
                            Cover letter
                          </a>
                        ) : null}
                        {!row.resumePdfUrl && !row.coverPdfUrl ? (
                          <span className="text-xs text-slate-400">None</span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {applications.length > 0 ? (
        <nav
          aria-label="Applications pagination"
          className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600"
        >
          <p>Showing {firstRow}–{firstRow + applications.length - 1} of {totalCount}</p>
          {pageCount > 1 ? (
            <div className="flex items-center gap-3">
              {page > 1 ? (
                <Link
                  href={applicationsHref(searchParams.toString(), { page: page === 2 ? null : String(page - 1) }, true)}
                  prefetch={false}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-50"
                >
                  Previous
                </Link>
              ) : null}
              <span>Page {page} of {pageCount}</span>
              {page < pageCount ? (
                <Link
                  href={applicationsHref(searchParams.toString(), { page: String(page + 1) }, true)}
                  prefetch={false}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-50"
                >
                  Next
                </Link>
              ) : null}
            </div>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

export function ApplicationsSidebar({
  profiles,
  selectedId,
}: {
  profiles: ProfileOption[];
  selectedId: string | null;
}) {
  const searchParams = useSearchParams();


  const allCount = profiles.reduce(
    (sum, profile) => sum + profile.applicationCount,
    0,
  );
  const items = [
    { id: null as string | null, label: "All profiles", count: allCount },
    ...profiles.map((profile) => ({
      id: profile.id,
      label: `${countryFlag(profile.country)} ${profile.code}.${profile.displayName}`,
      count: profile.applicationCount,
    })),
  ];

  return (
    <div className="space-y-1">
      <h2 className="mb-1 text-sm font-semibold text-slate-900">Profiles</h2>
      <p className="mb-3 text-xs text-slate-500">
        Applications created by the resume extension.
      </p>
      {items.map((item) => {
        const active = item.id === selectedId;
        return (
          <Link
            key={item.id ?? "all"}
            href={applicationsHref(searchParams.toString(), { profileId: item.id })}
            className={cn(
              "flex items-center justify-between rounded-xl px-3 py-2.5 text-sm transition",
              active
                ? "bg-white font-semibold text-slate-900 shadow-sm ring-1 ring-slate-200"
                : "text-slate-600 hover:bg-white/70",
            )}
          >
            <span className="truncate">{item.label}</span>
            <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
              {item.count}
            </span>
          </Link>
        );
      })}
      {profiles.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">
          No profiles assigned to you
        </p>
      ) : null}
    </div>
  );
}
