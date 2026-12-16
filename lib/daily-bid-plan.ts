import { formatInTimeZone } from "date-fns-tz";
import { z } from "zod";
import { dayRangeInZone, DEFAULT_TIMEZONE, shiftDateKey } from "@/lib/timezone";

export const MAX_DAILY_BID_TARGET = 10_000;
export const dailyBidTargetSchema = z.number().int().min(0).max(MAX_DAILY_BID_TARGET);

export function bidPlanTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return value;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function bidPlanCalendar(now: Date, timeZone: string) {
  const today = formatInTimeZone(now, timeZone, "yyyy-MM-dd");
  const yesterday = shiftDateKey(today, -1);
  const tomorrow = shiftDateKey(today, 1);
  return {
    yesterday,
    yesterdayStart: dayRangeInZone(yesterday, timeZone).start,
    todayStart: dayRangeInZone(today, timeZone).start,
    tomorrow,
    tomorrowStart: dayRangeInZone(tomorrow, timeZone).start,
  };
}
