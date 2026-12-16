import type { Role } from "@prisma/client";
import { profileAccessWhere } from "@/lib/access";
import { bidPlanCalendar, bidPlanTimeZone } from "@/lib/daily-bid-plan";
import { prisma } from "@/lib/prisma";

const pairKey = (profileId: string, memberId: string | null) => JSON.stringify([profileId, memberId]);

export async function getMissedDailyBidPlans(userId: string, role: Role, now: Date) {
  // Unlike manual announcements, these alerts are never stored in the shared feed.
  if (role !== "ADMIN" && role !== "MEMBER") return [];
  const scope = profileAccessWhere(userId, role);
  const own = role === "MEMBER" ? { memberId: userId } : {};
  const profiles = await prisma.profile.findMany({
    where: { ...scope, memberDailyBidPlans: { some: own } },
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
    const plans = await prisma.memberDailyBidPlan.findMany({
      where: {
        ...own,
        profileId: { in: ids },
        profile: scope,
        member: { role: { in: ["ADMIN", "MEMBER"] } },
        effectiveFrom: { lte: yesterdayStart },
      },
      distinct: ["profileId", "memberId"],
      orderBy: { effectiveFrom: "desc" },
      select: {
        profileId: true, memberId: true, target: true,
        member: { select: { name: true } },
        profile: { select: { code: true, displayName: true, assignedMembers: { select: { id: true } } } },
      },
    });
    const eligible = plans.filter((p) => p.target > 0 && p.profile.assignedMembers.some((m) => m.id === p.memberId));
    if (!eligible.length) return [];

    const grouped = await prisma.application.groupBy({
      by: ["profileId", "ownerId"],
      where: {
        profileId: { in: [...new Set(eligible.map((p) => p.profileId))] },
        ownerId: { in: [...new Set(eligible.map((p) => p.memberId))] },
        submitted: true,
        OR: [
          { submittedAt: day },
          { submittedAt: null, appliedAt: day },
          { submittedAt: null, appliedAt: null, createdAt: day },
        ],
      },
      _count: { _all: true },
    });
    const counts = new Map(grouped.map((row) => [pairKey(row.profileId, row.ownerId), row._count._all]));

    return eligible.flatMap((p) => {
      const actual = counts.get(pairKey(p.profileId, p.memberId)) ?? 0;
      return actual < p.target ? [{
        profileId: p.profileId, memberId: p.memberId, memberName: p.member.name,
        profileLabel: `${p.profile.code} · ${p.profile.displayName}`,
        date: yesterday, timeZone, target: p.target, actual,
      }] : [];
    });
  }));

  return results.flat().sort((a, b) => a.profileLabel.localeCompare(b.profileLabel) || a.memberName.localeCompare(b.memberName));
}
