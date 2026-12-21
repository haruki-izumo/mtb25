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

export function bidDayBounds(date: string, timeZone: string) {
  return {
    gte: dayRangeInZone(date, timeZone).start,
    lt: dayRangeInZone(shiftDateKey(date, 1), timeZone).start,
  };
}

export function bidPlanCalendar(now: Date, timeZone: string) {
  const today = formatInTimeZone(now, timeZone, "yyyy-MM-dd");
  const yesterday = shiftDateKey(today, -1);
  const tomorrow = shiftDateKey(today, 1);
  const bounds = bidDayBounds(yesterday, timeZone);
  return {
    yesterday,
    yesterdayStart: bounds.gte,
    todayStart: bounds.lt,
    tomorrow,
    tomorrowStart: dayRangeInZone(tomorrow, timeZone).start,
  };
}
