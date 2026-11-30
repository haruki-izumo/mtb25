"use client";

import type { PhoneCallDirection, RoundType } from "@prisma/client";
import { PHONE_CALL_DIRECTION_LABELS } from "@/lib/rounds";

/** Incoming / outgoing picker — renders only for phone call rounds. */
export function PhoneCallDirectionField({
  type,
  value,
  onChange,
}: {
  type: RoundType;
  value: PhoneCallDirection;
  onChange: (value: PhoneCallDirection) => void;
}) {
  if (type !== "PHONE_CALL") return null;
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-slate-700">
        Phone call type
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as PhoneCallDirection)}
        className="h-10 w-full rounded-xl border border-slate-200 px-3"
      >
        {Object.entries(PHONE_CALL_DIRECTION_LABELS).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
