"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession, assertCanAccessProfile } from "@/lib/auth-helpers";
import { profileAccessWhere } from "@/lib/access";
import { APPLICATION_STATUSES } from "@/lib/applications";

const statusSchema = z.object({
  applicationId: z.string().min(1),
  status: z.enum(APPLICATION_STATUSES),
});

async function loadApplicationForUser(applicationId: string) {
  const session = await requireSession();
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: { id: true, profileId: true, status: true, appliedAt: true },
  });
  if (!application) throw new Error("Application not found");
  await assertCanAccessProfile(
    session.user.id,
    session.user.role,
    application.profileId,
  );
  return application;
}

export async function updateApplicationStatus(input: {
  applicationId: string;
  status: (typeof APPLICATION_STATUSES)[number];
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const parsed = statusSchema.parse(input);
    await loadApplicationForUser(parsed.applicationId);
    await prisma.application.update({
      where: { id: parsed.applicationId },
      data: { status: parsed.status },
    });
    revalidatePath("/applications");
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to update status",
    };
  }
}

const submissionSchema = z.object({
  applicationId: z.string().min(1),
  action: z.enum(["confirm-now", "confirm-listed", "undo"]),
});

/** Recording a sent application is separate from changing its pipeline status. */
export async function updateApplicationSubmission(input: {
  applicationId: string;
  action: "confirm-now" | "confirm-listed" | "undo";
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { applicationId, action } = submissionSchema.parse(input);
    const session = await requireSession();
    const { id: userId, role } = session.user;
    if (role !== "ADMIN" && role !== "MEMBER") throw new Error("Not permitted");

    const profileScope = profileAccessWhere(userId, role);
    const scope = {
      id: applicationId,
      ownerId: role === "ADMIN" ? { not: null } : userId,
      ...(profileScope ? { profile: profileScope } : {}),
    };
    const row = await prisma.application.findFirst({
      where: scope,
      select: { submitted: true, appliedAt: true, createdAt: true },
    });
    if (!row) throw new Error("Application not found");

    const submitted = action !== "undo";
    // A repeat click must not overwrite an existing submission timestamp.
    if (row.submitted === submitted) return { ok: true };

    const now = new Date();
    const listedAt = row.appliedAt ?? row.createdAt;
    if (action === "confirm-listed" && listedAt > now) {
      throw new Error("The listed application time is in the future");
    }
    await prisma.application.updateMany({
      where: { ...scope, submitted: !submitted },
      data: {
        submitted,
        submittedAt: !submitted ? null : action === "confirm-listed" ? listedAt : now,
      },
    });
    revalidatePath("/applications");
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to record submission",
    };
  }
}
