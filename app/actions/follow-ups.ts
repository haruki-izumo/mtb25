"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { requireSession } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { ACTIVE_FOLLOW_UP_STATUSES, parseFollowUpDate } from "@/lib/follow-up-rules";

type FormState = { error?: string; saved?: boolean };

const fields = z.object({
  applicationId: z.string().min(1).max(128),
  operation: z.enum(["save", "clear"]),
  dueOn: z.string().max(10),
  ownerId: z.string().max(128),
  note: z.string().trim().max(200),
});

export async function saveApplicationFollowUp(_state: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireSession();
  if (user.role === "INTERVIEWER") return { error: "Interviewers can view, but not edit application follow-ups." };

  const parsed = fields.safeParse({
    applicationId: form.get("applicationId"),
    operation: form.get("operation"),
    dueOn: form.get("dueOn") ?? "",
    ownerId: form.get("ownerId") ?? "",
    note: form.get("note") ?? "",
  });
  if (!parsed.success) return { error: "Check the due date and owner. Keep the next step under 200 characters." };
  const { applicationId, operation, dueOn, ownerId, note } = parsed.data;
  const clear = operation === "clear";
  const date = parseFollowUpDate(dueOn);
  if (!clear && (!date || !ownerId || !note)) {
    return { error: "Enter a next step, real calendar date, and eligible owner." };
  }

  // Check editor and assignee on the same mutation, not against submitted
  // profile IDs or a stale dropdown. Scheduling never changes the bid owner.
  const scopes: Prisma.ProfileWhereInput[] = [];
  if (user.role === "MEMBER") scopes.push({ assignedMembers: { some: { id: user.id } } });
  if (!clear && !(user.role === "ADMIN" && ownerId === user.id)) {
    scopes.push({ assignedMembers: { some: { id: ownerId, role: { in: ["ADMIN", "MEMBER"] } } } });
  }
  const result = await prisma.application.updateMany({
    where: {
      id: applicationId,
      status: { in: ACTIVE_FOLLOW_UP_STATUSES },
      ...(scopes.length ? { profile: { AND: scopes } } : {}),
    },
    data: {
      followUpDueOn: clear ? null : date,
      followUpNote: clear ? null : note,
      followUpOwnerId: clear ? null : ownerId,
    },
  });
  if (!result.count) return { error: "This application or owner is no longer available for follow-up." };
  revalidatePath("/follow-ups");
  return { saved: true };
}
