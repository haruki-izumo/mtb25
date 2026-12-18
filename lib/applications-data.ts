import type { Role } from "@prisma/client";
import {
  endOfDay,
  endOfMonth,
  endOfWeek,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { formatInTimeZone, fromZonedTime, toZonedTime } from "date-fns-tz";
import { prisma } from "@/lib/prisma";
import { profileAccessWhere } from "@/lib/access";
import { dayRangeInZone, DEFAULT_TIMEZONE, shiftDateKey } from "@/lib/timezone";

const PAGE_SIZE = 50;

export function parseApplicationPage(value: string | undefined): number {
  if (!value || !/^[1-9]\d*$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : 1;
}

export type ApplicationDateRange =
  | "all"
  | "today"
  | "yesterday"
  | "week"
  | "month"
  | "custom";

const DATE_RANGES = new Set<ApplicationDateRange>([
  "all",
  "today",
  "yesterday",
  "week",
  "month",
  "custom",
]);

export function parseApplicationDateRange(
  value: string | undefined,
): ApplicationDateRange {
  if (value && DATE_RANGES.has(value as ApplicationDateRange)) {
    return value as ApplicationDateRange;
  }
  return "all";
}

function safePdfUrl(url: string | null): string | null {
  if (
    !url ||
    !(url.startsWith("/files/") || url.startsWith("/uploads/applications/"))
  ) {
    return null;
  }
  return url;
}

function dayStartInZone(dateKey: string, timeZone: string): Date {
  return fromZonedTime(`${dateKey}T00:00:00`, timeZone);
}

function dayEndInZone(dateKey: string, timeZone: string): Date {
  return fromZonedTime(`${dateKey}T23:59:59.999`, timeZone);
}

function rangeBounds(params: {
  range: ApplicationDateRange;
  from?: string;
  to?: string;
  timeZone: string;
}): { gte?: Date; lte?: Date } {
  const { range, from, to, timeZone } = params;
  const nowZoned = toZonedTime(new Date(), timeZone);

  switch (range) {
    case "today": {
      const start = startOfDay(nowZoned);
      const end = endOfDay(nowZoned);
      return {
        gte: fromZonedTime(start, timeZone),
        lte: fromZonedTime(end, timeZone),
      };
    }
    case "yesterday": {
      const today = formatInTimeZone(new Date(), timeZone, "yyyy-MM-dd");
      const { start, end } = dayRangeInZone(shiftDateKey(today, -1), timeZone);
      return { gte: start, lte: end };
    }
    case "week": {
      const start = startOfWeek(nowZoned, { weekStartsOn: 0 });
      const end = endOfWeek(nowZoned, { weekStartsOn: 0 });
      return {
        gte: fromZonedTime(start, timeZone),
        lte: fromZonedTime(end, timeZone),
      };
    }
    case "month": {
      const start = startOfMonth(nowZoned);
      const end = endOfMonth(nowZoned);
      return {
        gte: fromZonedTime(start, timeZone),
        lte: fromZonedTime(end, timeZone),
      };
    }
    case "custom": {
      const gte =
        from && /^\d{4}-\d{2}-\d{2}$/.test(from)
          ? dayStartInZone(from, timeZone)
          : undefined;
      const lte =
        to && /^\d{4}-\d{2}-\d{2}$/.test(to)
          ? dayEndInZone(to, timeZone)
          : undefined;
      return { gte, lte };
    }
    case "all":
      return {};
    default: {
      const _exhaustive: never = range;
      return _exhaustive;
    }
  }
}

export async function getApplicationsPageData(params: {
  userId: string;
  role: Role;
  profileId?: string;
  q?: string;
  range?: ApplicationDateRange;
  from?: string;
  to?: string;
  page?: number;
  timeZone?: string;
}) {
  const access = profileAccessWhere(params.userId, params.role);
  const query = params.q?.trim() ?? "";
  const range = params.range ?? "all";

  const timeZone = params.timeZone || (
    await prisma.user.findUnique({
      where: { id: params.userId },
      select: { timezone: true },
    })
  )?.timezone || DEFAULT_TIMEZONE;

  const bounds = rangeBounds({
    range,
    from: params.from,
    to: params.to,
    timeZone,
  });
  const createdAtFilter =
    bounds.gte || bounds.lte
      ? {
          createdAt: {
            ...(bounds.gte ? { gte: bounds.gte } : {}),
            ...(bounds.lte ? { lte: bounds.lte } : {}),
          },
        }
      : undefined;

  const profiles = await prisma.profile.findMany({
    where: access ?? {},
    orderBy: { code: "asc" },
    select: {
      id: true,
      code: true,
      displayName: true,
      country: true,
      // Sidebar counts follow the date range, not the chosen profile or search text.
      _count: {
        select: {
          applications: createdAtFilter ? { where: createdAtFilter } : true,
        },
      },
    },
  });

  const allowed = new Set(profiles.map((p) => p.id));
  const profileId =
    params.profileId && allowed.has(params.profileId)
      ? params.profileId
      : undefined;

  const scope = {
    ...(access ? { profile: access } : {}),
    ...(profileId ? { profileId } : {}),
  };

  const where = {
    ...scope,
    ...createdAtFilter,
    ...(query
      ? {
          OR: [
            { company: { contains: query, mode: "insensitive" as const } },
            { jobTitle: { contains: query, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const totalCount = await prisma.application.count({ where });
  const pageCount = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const page = Math.min(Math.max(1, params.page ?? 1), pageCount);
  const rows = totalCount === 0 ? [] : await prisma.application.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    // The detail API loads the generated résumé and cover letter on demand.
    // Keep those large JSON results out of the Applications list query.
    select: {
      id: true,
      company: true,
      jobTitle: true,
      url: true,
      status: true,
      submitted: true,
      submittedAt: true,
      mode: true,
      resumeTemplate: true,
      resumePdfUrl: true,
      coverPdfUrl: true,
      appliedAt: true,
      createdAt: true,
      profile: {
        select: {
          id: true,
          code: true,
          displayName: true,
          country: true,
        },
      },
      owner: { select: { id: true, name: true } },
    },
  });

  return {
    timeZone,
    profileId: profileId ?? null,
    range,
    from: params.from ?? null,
    to: params.to ?? null,
    query,
    totalCount,
    page,
    pageCount,
    firstRow: rows.length ? (page - 1) * PAGE_SIZE + 1 : 0,
    profiles: profiles.map((p) => ({
      id: p.id,
      code: p.code,
      displayName: p.displayName,
      country: p.country,
      applicationCount: p._count.applications,
    })),
    applications: rows.map((row) => ({
      id: row.id,
      company: row.company,
      jobTitle: row.jobTitle,
      url: row.url,
      status: row.status,
      submitted: row.submitted,
      submittedWhenLabel: row.submittedAt ? formatInTimeZone(
        row.submittedAt,
        timeZone,
        "MMM d, yyyy · h:mm a",
      ) : null,
      canRecordSubmission: !!row.owner && (params.role === "ADMIN" ||
        (params.role === "MEMBER" && row.owner.id === params.userId)),
      mode: row.mode,
      resumeTemplate: row.resumeTemplate,
      resumePdfUrl: safePdfUrl(row.resumePdfUrl),
      coverPdfUrl: safePdfUrl(row.coverPdfUrl),
      whenLabel: formatInTimeZone(
        row.appliedAt ?? row.createdAt,
        timeZone,
        "MMM d, yyyy · h:mm a",
      ),
      profile: row.profile,
      ownerName: row.owner?.name ?? null,
    })),
  };
}
