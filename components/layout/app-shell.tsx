import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import type { Role } from "@prisma/client";
import { IconRail } from "@/components/layout/icon-rail";
import { ResponsiveSidebar } from "@/components/layout/responsive-sidebar";
import { requireRenderSession } from "@/lib/auth-helpers";

import { bidCountHref, getMissedDailyBidPlans } from "@/lib/daily-bid-alerts";

type BidAlerts = Awaited<ReturnType<typeof getMissedDailyBidPlans>>;

async function BidTargetNotice({
  userId,
  role,
  initialAlerts,
}: {
  userId: string;
  role: Role;
  initialAlerts?: BidAlerts;
}) {
  if (role !== "ADMIN" && role !== "MEMBER") return null;

  // Fetch only for the signed-in viewer. A failed notice must not break navigation.
  const alerts = initialAlerts ?? await getMissedDailyBidPlans(userId, role, new Date()).catch(() => {
    console.error("[daily-bid-alerts] Could not load the in-app notice.");
    return [];
  });
  if (!alerts.length) return null;

  return (
    <details className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
      <summary className="cursor-pointer font-semibold">
        {alerts.length === 1
          ? `Daily bid target missed: ${alerts[0].actual} of ${alerts[0].target} applications`
          : `${alerts.length} daily bid targets missed`}
      </summary>
      <ul className="mt-2 space-y-1">
        {alerts.map((plan) => (
          <li key={JSON.stringify([plan.profileId, plan.memberId, plan.date])}>
            <Link href={`/profiles?id=${encodeURIComponent(plan.profileId)}&tab=settings`} prefetch={false} className="font-medium underline">
              {plan.profileLabel}
            </Link>
            {" · "}{userId === plan.memberId ? "You" : plan.memberName}{": "}
            {plan.actual} of {plan.target} applications counted for {plan.date} ({plan.timeZone}).
            {" "}<Link href={bidCountHref(plan)} prefetch={false} className="font-medium underline"
              aria-label={`View counted applications for ${plan.profileLabel}, ${userId === plan.memberId ? "you" : plan.memberName}, ${plan.date}`}>
              View counted applications
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

export async function AppShell({
  sidebar,
  children,
  bidAlerts,
}: {
  sidebar?: ReactNode;
  children: ReactNode;
  bidAlerts?: BidAlerts;
}) {
  const session = await requireRenderSession();
  return (
    <div className="min-h-screen overflow-x-clip bg-slate-100">
      <IconRail role={session.user.role} />
      <div className="pb-16 md:pb-0 md:pl-20">
        <div className="flex min-h-screen flex-col lg:flex-row">
          {sidebar ? <ResponsiveSidebar>{sidebar}</ResponsiveSidebar> : null}
          <main className="min-w-0 flex-1 p-3 sm:p-5 md:p-6">
            <Suspense fallback={null}>
              <BidTargetNotice userId={session.user.id} role={session.user.role} initialAlerts={bidAlerts} />
            </Suspense>
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
