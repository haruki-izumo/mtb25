import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { profileAccessWhere } from "@/lib/access";
import {
  addDaysToKey,
  calendarDateKey,
  formatAvailabilityText,
  getOpenIntervalsForDay,
  localDayEndUtc,
  localMinutesToUtc,
  weekdayOfKey,
  weekStartKeyOf,
  zonedDateKey,
  type BookedMeeting,
  type BusyInterval,
} from "@/lib/availability";
import { DEFAULT_TIMEZONE } from "@/lib/timezone";

type Iso = { startAt: string; endAt: string };

/** A viewer-local calendar day shown as a column in the grid. */
export type AvailabilityDay = {
  dateKey: string;
  weekday: number;
};

/** Availability as UTC instants, so the client can draw it in any timezone. */
export type AvailabilityGrid = {
  open: Iso[];
  /** Full-day blocks (in the subject's timezone). */
  blocked: Iso[];
  booked: BookedMeeting[];
};

type ScheduledBusy = BusyInterval &
  Omit<BookedMeeting, "startAt" | "endAt">;

const EMPTY_GRID: AvailabilityGrid = { open: [], blocked: [], booked: [] };

type RuleIn = { weekday: number; startMinute: number; endMinute: number };
type OverrideIn = {
  date: string;
  startMinute: number | null;
  endMinute: number | null;
  type: "BLOCK" | "OPEN";
};

/** Resolve the `week` URL param to the calendar-local Sunday (YYYY-MM-DD). */
function resolveWeekStartKey(week: string | undefined, calendarTimeZone: string) {
  if (week && /^\d{4}-\d{2}-\d{2}$/.test(week)) return weekStartKeyOf(week);
  const anchor = week ? new Date(week) : new Date();
  const safe = Number.isNaN(anchor.getTime()) ? new Date() : anchor;
  return weekStartKeyOf(zonedDateKey(safe, calendarTimeZone));
}

/**
 * Build the displayed Sun–Sat week. Rules/overrides live in the subject's
 * (profile's) local time, so we expand extra subject-days on each side to
 * cover any timezone offset, then hand UTC intervals to the client.
 */
function buildWeekGrid(params: {
  weekStartKey: string;
  calendarTimeZone: string;
  timeZone: string;
  rules: RuleIn[];
  overrides: OverrideIn[];
  busy: ScheduledBusy[];
}): { days: AvailabilityDay[]; grid: AvailabilityGrid } {
  const days = Array.from({ length: 7 }, (_, i) => {
    const dateKey = addDaysToKey(params.weekStartKey, i);
    return { dateKey, weekday: weekdayOfKey(dateKey) };
  });

  const rangeStart = localMinutesToUtc(
    params.weekStartKey,
    0,
    params.calendarTimeZone,
  );
  const rangeEnd = localDayEndUtc(days[6].dateKey, params.calendarTimeZone);

  const open: Iso[] = [];
  const blocked: Iso[] = [];
  for (let i = -2; i < 9; i++) {
    const dateKey = addDaysToKey(params.weekStartKey, i);
    for (const iv of getOpenIntervalsForDay({
      dateKey,
      timeZone: params.timeZone,
      rules: params.rules,
      overrides: params.overrides,
      busy: params.busy,
    })) {
      if (iv.startAt < rangeEnd && iv.endAt > rangeStart) {
        open.push({
          startAt: iv.startAt.toISOString(),
          endAt: iv.endAt.toISOString(),
        });
      }
    }
    const fullDayBlock = params.overrides.some(
      (o) =>
        o.date === dateKey &&
        o.type === "BLOCK" &&
        o.startMinute == null &&
        o.endMinute == null,
    );
    if (fullDayBlock) {
      blocked.push({
        startAt: localMinutesToUtc(dateKey, 0, params.timeZone).toISOString(),
        endAt: localDayEndUtc(dateKey, params.timeZone).toISOString(),
      });
    }
  }

  const booked = params.busy
    .filter((b) => b.startAt < rangeEnd && b.endAt > rangeStart)
    .map((b) => ({
      id: b.id,
      startAt: b.startAt.toISOString(),
      endAt: b.endAt.toISOString(),
      type: b.type,
      outcome: b.outcome,
      companyName: b.companyName,
      jobTitle: b.jobTitle,
      interviewerName: b.interviewerName,
      phoneCallDirection: b.phoneCallDirection,
      profileCode: b.profileCode,
      profileName: b.profileName,
      profileCountry: b.profileCountry,
    }));

  return { days, grid: { open, blocked, booked } };
}

function textSummaryFor(
  timeZone: string,
  rules: { weekday: number; startMinute: number; endMinute: number }[],
  overrides: {
    date: string;
    startMinute: number | null;
    endMinute: number | null;
    type: "BLOCK" | "OPEN";
  }[],
  busy: BusyInterval[],
) {
  const abbr = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "short",
  })
    .formatToParts(new Date())
    .find((p) => p.type === "timeZoneName")?.value;

  return formatAvailabilityText({
    fromDateKey: zonedDateKey(new Date(), timeZone),
    days: 7,
    timeZone,
    timeZoneLabel: abbr ?? "local",
    rules,
    overrides,
    busy,
  });
}

export async function getInterviewerAvailabilityData(params: {
  userId: string;
  weekStart?: string;
}) {
  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    include: {
      availabilityRules: true,
      availabilityOverrides: true,
      bookedRounds: {
        where: { outcome: { not: "CANCELED" } },
        select: {
          id: true,
          type: true,
          outcome: true,
          startAt: true,
          endAt: true,
          interviewerName: true,
          phoneCallDirection: true,
          process: {
            select: {
              companyName: true,
              jobTitle: true,
              profile: {
                select: { code: true, displayName: true, country: true },
              },
            },
          },
        },
      },
    },
  });

  if (!user) {
    return {
      mode: "interviewer" as const,
      interviewer: null,
      viewerTimeZone: DEFAULT_TIMEZONE,
      weekStart: null,
      days: [] as AvailabilityDay[],
      grid: EMPTY_GRID,
      textSummary: "",
    };
  }

  const viewerTimeZone = user.timezone || DEFAULT_TIMEZONE;
  const weekStartKey = resolveWeekStartKey(params.weekStart, viewerTimeZone);

  const rules = user.availabilityRules.map((r) => ({
    weekday: r.weekday,
    startMinute: r.startMinute,
    endMinute: r.endMinute,
  }));
  const overrides = user.availabilityOverrides.map((o) => ({
    date: calendarDateKey(o.date),
    startMinute: o.startMinute,
    endMinute: o.endMinute,
    type: o.type as "BLOCK" | "OPEN",
  }));
  const busy: ScheduledBusy[] = user.bookedRounds.map((r) => ({
    id: r.id,
    startAt: r.startAt,
    endAt: r.endAt,
    type: r.type,
    outcome: r.outcome,
    companyName: r.process.companyName,
    jobTitle: r.process.jobTitle,
    interviewerName: r.interviewerName,
    phoneCallDirection: r.phoneCallDirection,
    profileCode: r.process.profile.code,
    profileName: r.process.profile.displayName,
    profileCountry: r.process.profile.country,
  }));

  const { days, grid } = buildWeekGrid({
    weekStartKey,
    calendarTimeZone: viewerTimeZone,
    timeZone: user.timezone,
    rules,
    overrides,
    busy,
  });

  return {
    mode: "interviewer" as const,
    interviewer: {
      id: user.id,
      name: user.name,
      email: user.email,
      timezone: user.timezone,
      rules: user.availabilityRules,
    },
    viewerTimeZone,
    weekStart: weekStartKey,
    days,
    grid,
    textSummary: textSummaryFor(user.timezone, rules, overrides, busy),
  };
}

export async function getAvailabilityPageData(params: {
  userId: string;
  role: Role;
  profileId?: string;
  weekStart?: string;
}) {
  const viewer = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { timezone: true },
  });
  const viewerTimeZone = viewer?.timezone || DEFAULT_TIMEZONE;
  const access = profileAccessWhere(params.userId, params.role);
  const profiles = await prisma.profile.findMany({
    where: access ?? {},
    select: {
      id: true,
      code: true,
      displayName: true,
      country: true,
      timezone: true,
    },
    orderBy: { code: "asc" },
  });

  const requestedId = params.profileId;
  const fallbackId = profiles[0]?.id;
  const preferredId =
    requestedId && profiles.some((p) => p.id === requestedId)
      ? requestedId
      : fallbackId;

  if (!preferredId) {
    return {
      mode: "profile" as const,
      profiles,
      profile: null,
      viewerTimeZone,
      weekStart: null,
      days: [] as AvailabilityDay[],
      grid: EMPTY_GRID,
      textSummary: "",
    };
  }

  const profile = await prisma.profile.findFirst({
    where: { id: preferredId, ...(access ?? {}) },
    include: {
      availabilityRules: true,
      availabilityOverrides: true,
      interviewer: { select: { name: true } },
      processes: {
        select: {
          companyName: true,
          jobTitle: true,
          rounds: {
            where: { outcome: { not: "CANCELED" } },
            select: {
              id: true,
              type: true,
              outcome: true,
              startAt: true,
              endAt: true,
              interviewerName: true,
              phoneCallDirection: true,
            },
          },
        },
      },
    },
  });

  if (!profile) {
    return {
      mode: "profile" as const,
      profiles,
      profile: null,
      viewerTimeZone,
      weekStart: null,
      days: [] as AvailabilityDay[],
      grid: EMPTY_GRID,
      textSummary: "",
    };
  }

  // Keep the submitted profile-local day and hour visible regardless of who opens the page.
  const weekStartKey = resolveWeekStartKey(params.weekStart, profile.timezone);

  const busy: ScheduledBusy[] = profile.processes.flatMap((p) =>
    p.rounds.map((r) => ({
      id: r.id,
      startAt: r.startAt,
      endAt: r.endAt,
      type: r.type,
      outcome: r.outcome,
      companyName: p.companyName,
      jobTitle: p.jobTitle,
      interviewerName: r.interviewerName,
      phoneCallDirection: r.phoneCallDirection,
      profileCode: profile.code,
      profileName: profile.displayName,
      profileCountry: profile.country,
    })),
  );

  const rules = profile.availabilityRules.map((r) => ({
    weekday: r.weekday,
    startMinute: r.startMinute,
    endMinute: r.endMinute,
  }));

  const overrides = profile.availabilityOverrides.map((o) => ({
    date: calendarDateKey(o.date),
    startMinute: o.startMinute,
    endMinute: o.endMinute,
    type: o.type as "BLOCK" | "OPEN",
  }));

  const { days, grid } = buildWeekGrid({
    weekStartKey,
    calendarTimeZone: profile.timezone,
    timeZone: profile.timezone,
    rules,
    overrides,
    busy,
  });

  return {
    mode: "profile" as const,
    profiles,
    profile: {
      id: profile.id,
      code: profile.code,
      displayName: profile.displayName,
      country: profile.country,
      timezone: profile.timezone,
      rules: profile.availabilityRules,
      interviewerName: profile.interviewer?.name ?? null,
    },
    viewerTimeZone,
    weekStart: weekStartKey,
    days,
    grid,
    textSummary: textSummaryFor(profile.timezone, rules, overrides, busy),
  };
}
