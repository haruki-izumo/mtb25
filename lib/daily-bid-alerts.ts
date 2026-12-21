import type { Prisma, Role } from "@prisma/client";
import { profileAccessWhere } from "@/lib/access";
import { bidDayBounds, bidPlanCalendar, bidPlanTimeZone } from "@/lib/daily-bid-plan";
import { prisma } from "@/lib/prisma";

const pairKey = (profileId: string, memberId: string | null) => JSON.stringify([profileId, memberId]);

// Shared by the banner count and the counted-applications page.
export function countedApplicationDateWhere(day: { gte: Date; lt: Date }): Prisma.ApplicationWhereInput {
  return { OR: [{ appliedAt: day }, { appliedAt: null, createdAt: day }] };
}

export function bidCountHref({
  profileId, memberId, date, page = 1,
}: { profileId: string; memberId: string; date: string; page?: number }) {
  const params = new URLSearchParams({ profileId, memberId, date });
  if (page > 1) params.set("page", String(page));
  return `/applications/bid-count?${params}`;
}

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
        ...countedApplicationDateWhere(day),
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

const BID_COUNT_PAGE_SIZE = 50;
const isValidDate = (date: string) => {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) || date < "1900-01-01" || date > "2199-12-31") return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
};

export async function getCountedDailyBidApplications({
  userId, role, profileId, memberId, date, page, now,
}: { userId: string; role: Role; profileId: string; memberId: string; date: string; page: number; now: Date }) {
  if (role !== "ADMIN" && (role !== "MEMBER" || memberId !== userId)) return null;
  if (!profileId || !memberId || profileId.length > 128 || memberId.length > 128 || !isValidDate(date)) return null;

  // Read eligibility, count and page from a single snapshot.
  return prisma.$transaction(async (db) => {
    const profile = await db.profile.findFirst({
      where: { id: profileId, assignedMembers: { some: { id: memberId, role: { in: ["ADMIN", "MEMBER"] } } } },
      select: { code: true, displayName: true, timezone: true },
    });
    if (!profile) return null;
    const timeZone = bidPlanTimeZone(profile.timezone);
    const day = bidDayBounds(date, timeZone);
    if (day.lt > now || day.gte >= day.lt) return null;

    const plan = await db.memberDailyBidPlan.findFirst({
      where: { profileId, memberId, effectiveFrom: { lte: day.gte } },
      orderBy: { effectiveFrom: "desc" },
      select: { target: true, member: { select: { name: true } } },
    });
    if (!plan || plan.target <= 0) return null;

    const where = { profileId, ownerId: memberId, ...countedApplicationDateWhere(day) };
    const total = await db.application.count({ where });
    const pageCount = Math.max(1, Math.ceil(total / BID_COUNT_PAGE_SIZE));
    const selectedPage = Math.min(pageCount, Number.isSafeInteger(page) && page > 0 ? page : 1);
    const firstRow = (selectedPage - 1) * BID_COUNT_PAGE_SIZE;
    const rows = total ? await db.application.findMany({
      where, skip: firstRow, take: BID_COUNT_PAGE_SIZE,
      orderBy: [{ appliedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }, { id: "desc" }],
      select: { id: true, company: true, jobTitle: true, status: true, appliedAt: true, createdAt: true },
    }) : [];
    return { profile, timeZone, target: plan.target, memberName: plan.member.name, total, pageCount, page: selectedPage, firstRow, rows };
  }, { isolationLevel: "RepeatableRead" });
}
