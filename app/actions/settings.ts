"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { assertCanAccessProfile, requireSession } from "@/lib/auth-helpers";
import { RESUME_TEMPLATES } from "@/lib/rb5/pdf";
import { DEFAULT_TIMEZONE } from "@/lib/timezone";

/** The signed-in user's account timezone (User.timezone). */
export async function getPreferredTimezone(): Promise<string> {
  const session = await requireSession();
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { timezone: true },
  });
  return user?.timezone || DEFAULT_TIMEZONE;
}

export async function updateTimezone(timezone: string) {
  const parsed = z
    .string()
    .min(1)
    .refine(isValidTimeZone, "Invalid timezone")
    .parse(timezone);
  const session = await requireSession();
  await prisma.user.update({
    where: { id: session.user.id },
    data: { timezone: parsed },
  });
  revalidatePath("/", "layout");
}

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export async function updateResumeStyle(input: {
  profileId: string;
  resumeTemplateId: string;
}) {
  const session = await requireSession();
  const parsed = z
    .object({
      profileId: z.string().min(1),
      resumeTemplateId: z
        .string()
        .refine((id) => RESUME_TEMPLATES.some((t) => t.id === id)),
    })
    .parse(input);
  await assertCanAccessProfile(
    session.user.id,
    session.user.role,
    parsed.profileId,
  );
  await prisma.profile.update({
    where: { id: parsed.profileId },
    data: { resumeTemplateId: parsed.resumeTemplateId },
  });
  revalidatePath("/settings");
}

export async function changePassword(input: {
  currentPassword: string;
  newPassword: string;
}) {
  const session = await requireSession();
  const parsed = z
    .object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(8).max(100),
    })
    .parse(input);

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { passwordHash: true, sessionVersion: true },
  });
  if (!user) throw new Error("User not found");

  const ok = await bcrypt.compare(parsed.currentPassword, user.passwordHash);
  if (!ok) throw new Error("Current password is incorrect");

  const result = await prisma.user.updateMany({
    where: { id: session.user.id, sessionVersion: user.sessionVersion },
    data: { passwordHash: await bcrypt.hash(parsed.newPassword, 10), sessionVersion: { increment: 1 } },
  });
  if (result.count !== 1) throw new Error("Your password changed in another session. Sign in again before trying again.");
}
