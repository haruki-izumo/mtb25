import { fromZonedTime } from "date-fns-tz";
import { dayRangeInZone, shiftDateKey } from "@/lib/timezone";

export type InterviewRange = "all" | "today" | "7d" | "30d" | "90d" | "1y" | "custom";

export function validCalendarDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function interviewRangeBounds(
  filters: { range?: InterviewRange; from?: string; to?: string },
  timeZone: string,
  now = new Date(),
): { gte?: Date; lte?: Date } {
  if (filters.range === "today") {
    const { start, end } = dayRangeInZone(clockInZone(now, timeZone).slice(0, 10), timeZone);
    return { gte: start, lte: end };
  }
  if (filters.range === "custom") {
    const from = filters.from && validCalendarDateKey(filters.from) ? filters.from : undefined;
    const to = filters.to && validCalendarDateKey(filters.to) ? filters.to : undefined;
    return {
      gte: from ? dayRangeInZone(from, timeZone).start : undefined,
      lte: to ? dayRangeInZone(to, timeZone).end : undefined,
    };
  }
  const days = { "7d": 7, "30d": 30, "90d": 90 } as const;
  const clock = clockInZone(now, timeZone);
  const today = clock.slice(0, 10);
  const wallTime = clock.slice(11) + "." + String(now.getUTCMilliseconds()).padStart(3, "0");
  if (filters.range === "7d" || filters.range === "30d" || filters.range === "90d") {
    return { gte: fromZonedTime(`${shiftDateKey(today, -days[filters.range])}T${wallTime}`, timeZone) };
  }
  if (filters.range === "1y") {
    const [year, month, day] = today.split("-").map(Number);
    const previousYear = year - 1;
    const lastDay = new Date(Date.UTC(previousYear, month, 0)).getUTCDate();
    const previous = `${String(previousYear).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
    return { gte: fromZonedTime(`${previous}T${wallTime}`, timeZone) };
  }
  return {};
}

const DAY_MS = 86_400_000;

export function timeInZone(
  value: Date | string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
) {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone }).format(new Date(value));
}

// Build a wall-clock string from Intl parts, not a Date reconstructed in the
// runtime's timezone (which may have its own DST gap at the wall-clock time).
export function clockInZone(value: Date | string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${fields.year.padStart(4, "0")}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}:${fields.second}`;
}

/** Parse a datetime-local value in the displayed account zone, not the browser zone. */
export function parseInterviewWallTime(value: string, timeZone: string):
  { ok: true; startAt: string } | { ok: false; error: string } {
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ||
      !validCalendarDateKey(value.slice(0, 10))) return { ok: false, error: "Enter a valid start date and time." };

  const wallAsUtc = Date.parse(value + ":00Z");
  const matches = new Set<number>();
  // Sample the surrounding offsets, then round-trip candidate instants. That
  // finds both readings of a repeated hour without depending on the host zone.
  for (const delta of [-DAY_MS, 0, DAY_MS]) {
    const sample = wallAsUtc + delta;
    const displayedAsUtc = Date.parse(clockInZone(new Date(sample), timeZone) + "Z");
    const candidate = wallAsUtc - (displayedAsUtc - sample);
    if (clockInZone(new Date(candidate), timeZone).slice(0, 16) === value) matches.add(candidate);
  }
  if (matches.size === 0) {
    return { ok: false, error: "That time does not exist in this timezone on that date. Choose a different time." };
  }
  if (matches.size > 1) {
    return { ok: false, error: "That time occurs twice in this timezone on that date. Choose a different time or a listed slot." };
  }
  return { ok: true, startAt: new Date([...matches][0]).toISOString() };
}
