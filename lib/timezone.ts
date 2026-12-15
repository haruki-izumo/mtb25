import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

export const DEFAULT_TIMEZONE = "America/New_York";

/** Timezone choices shared by Settings, My Team and Profiles. */
export const TIMEZONE_OPTIONS = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "Europe/London",
  "UTC",
] as const;

const LABEL_OVERRIDES: Record<string, string> = {
  "America/New_York": "Eastern",
  "America/Chicago": "Central",
  "America/Denver": "Mountain",
  "America/Los_Angeles": "Pacific",
  "America/Toronto": "Eastern",
  "Europe/London": "London",
  UTC: "UTC",
};

/** e.g. "UTC-4 Eastern (EDT)" */
export function formatTimezoneLabel(
  timeZone: string,
  at: Date = new Date(),
): string {
  const offset = formatInTimeZone(at, timeZone, "xxx"); // -04:00
  const abbr = formatInTimeZone(at, timeZone, "zzz");
  const name = LABEL_OVERRIDES[timeZone] ?? timeZone.split("/").pop() ?? timeZone;
  const utcOffset = `UTC${offset.replace(":00", "").replace("-0", "-").replace("+0", "+")}`;
  return `${utcOffset} ${name} (${abbr})`;
}

export function countryFlag(countryCode: string): string {
  const code = countryCode.toUpperCase();
  if (code.length !== 2) return "🏳️";
  const A = 0x1f1e6;
  return String.fromCodePoint(
    A + code.charCodeAt(0) - 65,
    A + code.charCodeAt(1) - 65,
  );
}

export function shiftDateKey(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return utc.toISOString().slice(0, 10);
}

/** Sunday–Saturday in the account calendar, optionally shifted by whole weeks. */
export function weekRangeInZone(anchor: Date, timeZone: string, offsetWeeks = 0) {
  const anchorKey = formatInTimeZone(anchor, timeZone, "yyyy-MM-dd");
  // date-fns "i" is ISO weekday: Monday 1 … Sunday 7. Sunday starts the grid.
  const dow = Number(formatInTimeZone(anchor, timeZone, "i")) % 7;
  const weekStartKey = shiftDateKey(anchorKey, offsetWeeks * 7 - dow);
  const weekEndKey = shiftDateKey(weekStartKey, 6);
  return {
    weekStartKey,
    start: fromZonedTime(`${weekStartKey}T00:00:00`, timeZone),
    end: fromZonedTime(`${weekEndKey}T23:59:59.999`, timeZone),
  };
}

export function dayRangeInZone(day: string | Date, timeZone: string) {
  const dateKey = typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? day
    : formatInTimeZone(day, timeZone, "yyyy-MM-dd");
  return {
    start: fromZonedTime(`${dateKey}T00:00:00`, timeZone),
    end: fromZonedTime(`${dateKey}T23:59:59.999`, timeZone),
  };
}
