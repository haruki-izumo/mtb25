import type { Role } from "@prisma/client";
import { profileAccessWhere } from "@/lib/access";
import { bidPlanCalendar, bidPlanTimeZone } from "@/lib/daily-bid-plan";
import { prisma } from "@/lib/prisma";

export async function getMissedDailyBidPlans(userId: string, role: Role, now: Date) {
  // Unlike manual announcements, these alerts are never stored in the shared feed.
  if (role !== "ADMIN" && role !== "MEMBER") return [];
  const scope = profileAccessWhere(userId, role);
  const profiles = await prisma.profile.findMany({
    where: { ...scope, dailyBidPlans: { some: {} } },
    orderBy: { code: "asc" },
    select: { id: true, timezone: true },
  });
  const byZone = new Map<string, string[]>();
  for (const profile of profiles) {
    const zone = bidPlanTimeZone(profile.timezone);
    const ids = byZone.get(zone) ?? [];
    ids.push(profile.id);
    byZone.set(zone, ids);
  }

  const results = await Promise.all([...byZone].map(async ([timeZone, ids]) => {
    const { yesterday, yesterdayStart, todayStart } = bidPlanCalendar(now, timeZone);
    const day = { gte: yesterdayStart, lt: todayStart };
    const counted = await prisma.profile.findMany({
      where: { ...scope, id: { in: ids } },
      select: {
        id: true,
        code: true,
        displayName: true,
        dailyBidPlans: {
          where: { effectiveFrom: { lte: yesterdayStart } },
          orderBy: { effectiveFrom: "desc" },
          take: 1,
          select: { target: true },
        },
        _count: {
          select: {
            applications: {
              where: {
                submitted: true,
                OR: [
                  { submittedAt: day },
                  { submittedAt: null, appliedAt: day },
                  { submittedAt: null, appliedAt: null, createdAt: day },
                ],
              },
            },
          },
        },
      },
    });
    return counted.flatMap((p) => {
      const target = p.dailyBidPlans[0]?.target ?? 0;
      const actual = p._count.applications;
      return actual < target
        ? [{ profileId: p.id, profileLabel: `${p.code} · ${p.displayName}`, date: yesterday, timeZone, target, actual }]
        : [];
    });
  }));

  return results.flat().sort((a, b) => a.profileLabel.localeCompare(b.profileLabel));
}
