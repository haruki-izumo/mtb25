"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { profileAccessWhere } from "@/lib/access";
import { requireRole } from "@/lib/auth-helpers";
import { bidPlanCalendar, bidPlanTimeZone, dailyBidTargetSchema } from "@/lib/daily-bid-plan";
import { prisma } from "@/lib/prisma";

export async function saveDailyBidPlan(profileId: string, target: number) {
  const { user } = await requireRole(["ADMIN", "MEMBER"]);
  if (!z.string().min(1).max(128).safeParse(profileId).success ||
      !dailyBidTargetSchema.safeParse(target).success) {
    return { ok: false as const, error: "Enter a whole number from 0 to 10,000." };
  }

  const profile = await prisma.profile.findFirst({
    where: { id: profileId, ...profileAccessWhere(user.id, user.role) },
    select: { timezone: true },
  });
  if (!profile) return { ok: false as const, error: "Profile not found." };

  const timeZone = bidPlanTimeZone(profile.timezone);
  const { tomorrowStart: effectiveFrom, tomorrow } = bidPlanCalendar(new Date(), timeZone);
  await prisma.dailyBidPlan.upsert({
    where: { profileId_effectiveFrom: { profileId, effectiveFrom } },
    create: { profileId, effectiveFrom, target },
    update: { target },
  });
  revalidatePath("/profiles");
  revalidatePath("/");
  return { ok: true as const, effectiveDate: tomorrow };
}
