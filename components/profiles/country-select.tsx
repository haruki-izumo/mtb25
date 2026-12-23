"use client";

import { useMemo } from "react";
import { SearchSelect } from "@/components/ui/search-select";
import { countryFlag } from "@/lib/timezone";

type Country = { code: string; label: string };

export function CountrySelect({
  value,
  onChange,
  countries,
  className,
}: {
  value: string;
  onChange: (code: string) => void;
  countries: readonly Country[];
  className?: string;
}) {
  const items = useMemo(
    () =>
      countries.map((c) => ({
        value: c.code,
        label: c.label,
        icon: countryFlag(c.code),
        meta: c.code,
      })),
    [countries],
  );

  return (
    <SearchSelect
      value={value}
      onChange={onChange}
      items={items}
      placeholder="Select country"
      searchPlaceholder="Search country…"
      className={className}
    />
  );
}
