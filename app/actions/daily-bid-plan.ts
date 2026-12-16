"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth-helpers";
import { bidPlanCalendar, bidPlanTimeZone, dailyBidTargetSchema } from "@/lib/daily-bid-plan";
import { prisma } from "@/lib/prisma";

const idSchema = z.string().min(1).max(128);

export async function saveDailyBidPlan(profileId: string, memberId: string, target: number) {
  const { user } = await requireRole(["ADMIN", "MEMBER"]);
  if (!idSchema.safeParse(profileId).success || !idSchema.safeParse(memberId).success) {
    return { ok: false as const, error: "Select a profile and an assigned member." };
  }
  if (!dailyBidTargetSchema.safeParse(target).success) {
    return { ok: false as const, error: "Enter a whole number from 0 to 10,000." };
  }
  if (user.role !== "ADMIN" && user.id !== memberId) {
    return { ok: false as const, error: "You can only edit your own target." };
  }
  const profile = await prisma.profile.findFirst({
    where: { id: profileId, assignedMembers: { some: { id: memberId, role: { in: ["ADMIN", "MEMBER"] } } } },
    select: { timezone: true },
  });
  if (!profile) return { ok: false as const, error: "Member is not assigned to this profile." };

  const timeZone = bidPlanTimeZone(profile.timezone);
  const { tomorrowStart: effectiveFrom, tomorrow } = bidPlanCalendar(new Date(), timeZone);
  await prisma.memberDailyBidPlan.upsert({
    where: { profileId_memberId_effectiveFrom: { profileId, memberId, effectiveFrom } },
    create: { profileId, memberId, effectiveFrom, target },
    update: { target },
  });
  revalidatePath("/profiles");
  revalidatePath("/");
  return { ok: true as const, effectiveDate: tomorrow };
}
