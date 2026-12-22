"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { requireSession } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { EMPTY_JOB_METADATA } from "@/lib/job-posting-discovery";
import { normalizeJobPostingUrl, visibleImportedJobs, parseJobPostingForm, parseJobPostingId } from "@/lib/job-posting-rules";

type FormState = { error?: string; notice?: string; submission?: number };

function uniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function saveJobPosting(id: string | null, previous: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireSession();
  const result = parseJobPostingForm(form);
  if ("error" in result) return { error: result.error };
  try {
    if (id !== null) {
      if (!parseJobPostingId(id)) return { error: "This saved posting is no longer available." };
      const updated = await prisma.savedJobPosting.updateMany({
        where: { ownerId: user.id, id, sourceUrl: result.data.sourceUrl }, data: result.data,
      });
      const replaced = updated.count ? updated : await prisma.savedJobPosting.updateMany({
        where: { ownerId: user.id, id, sourceUrl: { not: result.data.sourceUrl } },
        data: { ...result.data, ...EMPTY_JOB_METADATA, fullDescription: null, markedAppliedAt: null },
      });
      if (!replaced.count) return { error: "This saved posting is no longer available." };
    } else {
      await prisma.savedJobPosting.create({ data: { ...result.data, ownerId: user.id } });
    }
  } catch (error) {
    if (!uniqueViolation(error)) throw error;
    return { error: "You already saved a posting with this link." };
  }
  revalidatePath("/job-postings");
  return { notice: id ? "Changes saved." : "Posting saved to My saved jobs.", submission: (previous?.submission ?? 0) + 1 };
}

async function importedPostingSnapshot(id: string) {
  if (!parseJobPostingId(id)) return null;
  const posting = await prisma.importedJobPosting.findUnique({
    where: { id, ...visibleImportedJobs() },
    select: { title: true, company: true, location: true, sourceUrl: true, description: true, fullDescription: true, regions: true,
      jobTypes: true, salaryMin: true, salaryMax: true, salaryAmount: true, salaryCurrency: true, salaryPeriod: true },
  });
  const sourceUrl = posting && normalizeJobPostingUrl(posting.sourceUrl);
  return posting && sourceUrl ? { ...posting, sourceUrl } : null;
}

export async function saveImportedJobPosting(id: string): Promise<FormState> {
  const { user } = await requireSession();
  const posting = await importedPostingSnapshot(id);
  if (!posting) return { error: "This listing is no longer available." };
  try {
    await prisma.savedJobPosting.create({ data: { ...posting, ownerId: user.id } });
  } catch (error) {
    if (!uniqueViolation(error)) throw error;
    return { notice: "This posting is already saved." };
  }
  revalidatePath("/job-postings");
  return { notice: "Posting saved to My saved jobs." };
}

export async function markImportedJobApplied(id: string): Promise<FormState> {
  const { user } = await requireSession();
  const posting = await importedPostingSnapshot(id);
  if (!posting) return { error: "This listing is no longer available." };

  const markedAppliedAt = new Date();
  const key = { ownerId: user.id, sourceUrl: posting.sourceUrl };
  // Save a private copy if needed, without overwriting existing manual edits.
  await prisma.$transaction([
    prisma.savedJobPosting.createMany({
      data: { ...posting, ownerId: user.id, markedAppliedAt },
      skipDuplicates: true,
    }),
    prisma.savedJobPosting.updateMany({
      where: { ...key, markedAppliedAt: null },
      data: { markedAppliedAt },
    }),
  ]);
  revalidatePath("/job-postings");
  return { notice: "Marked as applied and saved to My saved jobs." };
}

export async function setSavedJobApplied(id: string, applied: boolean): Promise<FormState> {
  const { user } = await requireSession();
  if (!parseJobPostingId(id) || typeof applied !== "boolean") {
    return { error: "This saved posting is no longer available." };
  }
  const updated = await prisma.savedJobPosting.updateMany({
    where: { id, ownerId: user.id },
    data: { markedAppliedAt: applied ? new Date() : null },
  });
  if (!updated.count) return { error: "This saved posting is no longer available." };
  revalidatePath("/job-postings");
  return { notice: applied ? "Marked as applied." : "Applied status cleared." };
}

export async function removeSavedJobPosting(id: string): Promise<FormState> {
  const { user } = await requireSession();
  if (!parseJobPostingId(id)) return { error: "This saved posting is no longer available." };
  const deleted = await prisma.savedJobPosting.deleteMany({ where: { id, ownerId: user.id } });
  if (!deleted.count) return { error: "This saved posting is no longer available." };
  revalidatePath("/job-postings");
  return { notice: "Posting removed." };
}
