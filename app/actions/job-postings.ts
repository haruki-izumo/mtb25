"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { requireSession } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { normalizeJobPostingUrl, parseJobPostingForm } from "@/lib/job-posting-rules";

type FormState = { error?: string; notice?: string; submission?: number };

function uniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function validId(id: string) {
  return typeof id === "string" && /^[a-z0-9]{1,64}$/.test(id);
}

export async function saveJobPosting(id: string | null, previous: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireSession();
  const result = parseJobPostingForm(form);
  if ("error" in result) return { error: result.error };
  try {
    if (id !== null) {
      if (!validId(id)) return { error: "This saved posting is no longer available." };
      const updated = await prisma.savedJobPosting.updateMany({ where: { ownerId: user.id, id }, data: result.data });
      if (!updated.count) return { error: "This saved posting is no longer available." };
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

export async function saveImportedJobPosting(id: string): Promise<FormState> {
  const { user } = await requireSession();
  if (!validId(id)) return { error: "This listing is no longer available." };
  const posting = await prisma.importedJobPosting.findUnique({
    where: { id },
    select: { title: true, company: true, location: true, sourceUrl: true, description: true, regions: true },
  });
  const sourceUrl = posting && normalizeJobPostingUrl(posting.sourceUrl);
  if (!posting || !sourceUrl) return { error: "This listing is no longer available." };
  try {
    await prisma.savedJobPosting.create({ data: { ...posting, sourceUrl, ownerId: user.id } });
  } catch (error) {
    if (!uniqueViolation(error)) throw error;
    return { notice: "This posting is already saved." };
  }
  revalidatePath("/job-postings");
  return { notice: "Posting saved to My saved jobs." };
}

export async function removeSavedJobPosting(id: string): Promise<FormState> {
  const { user } = await requireSession();
  if (!validId(id)) return { error: "This saved posting is no longer available." };
  const deleted = await prisma.savedJobPosting.deleteMany({ where: { id, ownerId: user.id } });
  if (!deleted.count) return { error: "This saved posting is no longer available." };
  revalidatePath("/job-postings");
  return { notice: "Posting removed." };
}
