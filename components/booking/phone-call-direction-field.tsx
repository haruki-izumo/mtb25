"use client";

import type { PhoneCallDirection, RoundType } from "@prisma/client";
import { PHONE_CALL_DIRECTION_LABELS } from "@/lib/rounds";

/**
 * Incoming / outgoing picker — renders only for phone call rounds.
 * Outgoing calls also get a phone number input (the number to dial).
 */
export function PhoneCallDirectionField({
  type,
  value,
  onChange,
  phoneNumber,
  onPhoneNumberChange,
}: {
  type: RoundType;
  value: PhoneCallDirection;
  onChange: (value: PhoneCallDirection) => void;
  phoneNumber: string;
  onPhoneNumberChange: (value: string) => void;
}) {
  if (type !== "PHONE_CALL") return null;
  return (
    <>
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
      {value === "OUTGOING" ? (
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-slate-700">
            Phone number
          </span>
          <input
            type="tel"
            value={phoneNumber}
            onChange={(e) => onPhoneNumberChange(e.target.value)}
            maxLength={50}
            className="h-10 w-full rounded-xl border border-slate-200 px-3"
            placeholder="+1 555 123 4567"
          />
        </label>
      ) : null}
    </>
  );
}
