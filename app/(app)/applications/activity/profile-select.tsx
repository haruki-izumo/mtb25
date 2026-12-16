"use client";

import type { ReactNode } from "react";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { activityHref } from "@/lib/application-activity-navigation";

export function ProfileActivitySelect({ defaultValue, reportDate, className, children }: {
  defaultValue: string;
  reportDate: string;
  className: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return <>
    <select id="activity-profile" name="profileId" defaultValue={defaultValue} className={className}
      aria-busy={pending}
      onChange={(event) => {
        const profileId = event.currentTarget.value;
        const field = event.currentTarget.form?.elements.namedItem("date");
        const date = field instanceof HTMLInputElement && field.value && field.validity.valid
          ? field.value : reportDate;
        // A different profile starts with the whole day, not the previous
        // profile's selected hour or page of results.
        startTransition(() => router.push(activityHref({ profileId, date }), { scroll: false }));
      }}>
      {children}
    </select>
    <p role="status" className="sr-only">{pending ? "Updating hourly activity." : ""}</p>
  </>;
}
