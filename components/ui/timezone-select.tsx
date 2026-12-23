"use client";

import { useMemo } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { SearchSelect } from "@/components/ui/search-select";
import { TIMEZONE_OPTIONS } from "@/lib/timezone";

/** "+05:30" → "UTC+5:30", "+00:00" → "UTC" */
function utcOffsetLabel(offset: string) {
  if (offset === "+00:00" || offset === "Z") return "UTC";
  const [hours, minutes] = offset.slice(1).split(":");
  const sign = offset[0];
  return `UTC${sign}${Number(hours)}${minutes && minutes !== "00" ? `:${minutes}` : ""}`;
}

/** Searchable list of every IANA time zone, with its current UTC offset. */
export function TimezoneSelect({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (timeZone: string) => void;
  className?: string;
}) {
  const items = useMemo(() => {
    const now = new Date();
    const zones: readonly string[] = TIMEZONE_OPTIONS;
    const list = value && !zones.includes(value) ? [value, ...zones] : zones;
    return list.map((tz) => {
      let meta: string | undefined;
      let abbr = "";
      try {
        meta = utcOffsetLabel(formatInTimeZone(now, tz, "xxx"));
        abbr = formatInTimeZone(now, tz, "zzz");
      } catch {
        // Unknown zone name saved earlier: still show it, without an offset.
      }
      return { value: tz, label: tz, meta, keywords: abbr };
    });
  }, [value]);

  return (
    <SearchSelect
      value={value}
      onChange={onChange}
      items={items}
      placeholder="Select timezone"
      searchPlaceholder="Search city, region or UTC offset…"
      className={className}
    />
  );
}
