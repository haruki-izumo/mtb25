import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "@/lib/prisma";
import { bidPlanTimeZone } from "@/lib/daily-bid-plan";

export type MemberBidPlanSettings = {
  timeZone: string;
  members: {
    memberId: string;
    name: string;
    currentTarget: number;
    scheduled: { target: number; date: string } | null;
  }[];
};

export async function getMemberBidPlanSettings(
  profileId: string,
  timezone: string,
  members: { id: string; name: string }[],
  now = new Date(),
): Promise<MemberBidPlanSettings> {
  const timeZone = bidPlanTimeZone(timezone);
  if (!members.length) return { timeZone, members: [] };
  const shared = {
    where: { profileId, memberId: { in: members.map((m) => m.id) } },
    distinct: ["memberId"] as ["memberId"],
    select: { memberId: true, target: true, effectiveFrom: true },
  };
  const [current, next] = await Promise.all([
    prisma.memberDailyBidPlan.findMany({
      ...shared,
      where: { ...shared.where, effectiveFrom: { lte: now } },
      orderBy: { effectiveFrom: "desc" },
    }),
    prisma.memberDailyBidPlan.findMany({
      ...shared,
      where: { ...shared.where, effectiveFrom: { gt: now } },
      orderBy: { effectiveFrom: "asc" },
    }),
  ]);
  const currentByMember = new Map(current.map((p) => [p.memberId, p.target]));
  const nextByMember = new Map(next.map((p) => [p.memberId, p]));
  return {
    timeZone,
    members: members.map(({ id, name }) => {
      const scheduled = nextByMember.get(id);
      return {
        memberId: id,
        name,
        currentTarget: currentByMember.get(id) ?? 0,
        scheduled: scheduled ? {
          target: scheduled.target,
          date: formatInTimeZone(scheduled.effectiveFrom, timeZone, "yyyy-MM-dd"),
        } : null,
      };
    }),
  };
}
