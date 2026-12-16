import { Prisma, type Role } from "@prisma/client";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { profileAccessWhere } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { DEFAULT_TIMEZONE, shiftDateKey } from "@/lib/timezone";

const HOUR_MS = 60 * 60 * 1000;
const PAGE_SIZE = 25;

export function activityTimeZone(value?: string) {
  if (!value) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return value;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function validActivityDate(value?: string): value is string {
  if (!value || !/^(?:19\d\d|20\d\d|21\d\d)-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function activityDate(value: string | undefined, timeZone: string, now = new Date()) {
  const today = formatInTimeZone(now, timeZone, "yyyy-MM-dd");
  return { today, date: validActivityDate(value) ? value : today };
}

export function getActivityHours(date: string, timeZone: string) {
  // Advancing the local date first gives a 23-, 24-, or 25-hour day on DST
  // boundaries. The half-open ranges keep midnight out of the wrong day.
  const start = fromZonedTime(date + "T00:00:00", timeZone);
  const end = fromZonedTime(shiftDateKey(date, 1) + "T00:00:00", timeZone);
  const hours: Array<{ index: number; start: Date; end: Date; label: string; clock: string; endLabel: string; offset: string }> = [];
  for (let ms = start.getTime(); ms < end.getTime(); ms += HOUR_MS) {
    const current = new Date(ms);
    const next = new Date(Math.min(ms + HOUR_MS, end.getTime()));
    hours.push({
      index: hours.length, start: current, end: next,
      label: formatInTimeZone(current, timeZone, "h:mm a"),
      clock: formatInTimeZone(current, timeZone, "HH:mm"),
      endLabel: formatInTimeZone(next, timeZone, "h:mm a"),
      offset: formatInTimeZone(current, timeZone, "xxx"),
    });
  }
  return { start, end, hours };
}


function parseHour(value: string | undefined, length: number) {
  if (value === undefined || !/^(?:0|[1-9]\d?)$/.test(value)) return null;
  const index = Number(value);
  return index < length ? index : null;
}

// Prisma stores UTC timestamps without an offset. Pass UTC ISO wall values to
// this cast, so SQL doesn't depend on the database session's timezone.
const sqlTimestamp = (date: Date) => date.toISOString().slice(0, -1);

export async function getApplicationActivity(params: {
  userId: string; role: Role; profileId?: string; date?: string; timeZone?: string; hour?: string; page: number; now?: Date;
}) {
  const timeZone = activityTimeZone(params.timeZone);
  const { date, today } = activityDate(params.date, timeZone, params.now);
  const { start, end, hours } = getActivityHours(date, timeZone);
  const hourIndex = parseHour(params.hour, hours.length);
  const selectedHour = hourIndex === null ? null : hours[hourIndex];
  const profilesWhere = profileAccessWhere(params.userId, params.role);

  return prisma.$transaction(async (db) => {
    const profiles = await db.profile.findMany({
      where: profilesWhere,
      select: { id: true, code: true, displayName: true, country: true },
      orderBy: [{ code: "asc" }, { id: "asc" }],
    });
    const profile = params.profileId ? profiles.find(({ id }) => id === params.profileId) : profiles[0];
    if (params.profileId && !profile) return null;
    const base = { profiles, profile: profile ?? null, date, today, timeZone,
      invalidDate: !!params.date && !validActivityDate(params.date), selectedHour };
    if (!profile || hours.length === 0) {
      return { ...base, hours: [], total: 0, visibleTotal: 0, page: 1, pageCount: 1, firstRow: 0, rows: [] };
    }

    // The existing Applications date filter counts by createdAt. Use exactly
    // the same recorded-time basis and never select résumé/cover content.
    const aggregation = await db.$queryRaw<{ bucket: number; count: number }[]>`
      SELECT floor(EXTRACT(EPOCH FROM ("createdAt" - ${sqlTimestamp(start)}::timestamp)) / 3600)::int AS bucket,
             COUNT(*)::int AS count
      FROM "Application"
      WHERE "profileId" = ${profile.id} AND "createdAt" >= ${sqlTimestamp(start)}::timestamp
        AND "createdAt" < ${sqlTimestamp(end)}::timestamp
      GROUP BY bucket
    `;
    const counts = new Map(aggregation.map(({ bucket, count }) => [bucket, count]));
    const filledHours = hours.map((hour) => ({ ...hour, count: counts.get(hour.index) ?? 0 }));
    const total = filledHours.reduce((sum, hour) => sum + hour.count, 0);
    const visibleTotal = hourIndex === null ? total : filledHours[hourIndex].count;
    const pageCount = Math.max(1, Math.ceil(visibleTotal / PAGE_SIZE));
    const page = Math.min(Math.max(1, params.page), pageCount);
    const skip = (page - 1) * PAGE_SIZE;
    const rows = visibleTotal === 0 ? [] : await db.application.findMany({
      where: {
        profileId: profile.id,
        createdAt: { gte: selectedHour?.start ?? start, lt: selectedHour?.end ?? end },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip, take: PAGE_SIZE,
      select: { id: true, createdAt: true, company: true, jobTitle: true, status: true },
    });
    return { ...base, hours: filledHours, total, visibleTotal, page, pageCount, firstRow: rows.length ? skip + 1 : 0,
      rows: rows.map((row) => ({ ...row, timestamp: formatInTimeZone(row.createdAt, timeZone, "h:mm a (xxx)") })) };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
