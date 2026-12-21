"use server";

import { revalidatePath } from "next/cache";
import { addMinutes } from "date-fns";
import { z } from "zod";
import type { Prisma, ProcessStatus, RoundOutcome, RoundType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withBookingTransaction } from "@/lib/booking-transaction";
import {
  requireSession,
  assertCanAccessProfile,
  assertCanGiveRoundFeedback,
} from "@/lib/auth-helpers";
import {
  BOOKING_DURATIONS,
  calendarDateKey,
  getBookableSlots,
  getOpenIntervalsForDay,
  rangesOverlap,
  zonedDateKey,
  type BookingDuration,
} from "@/lib/availability";
import { roundHasRatingAndFeedback } from "@/lib/rounds";
import { deleteStoredFileByUrl } from "@/lib/file-storage";
import { canEditProcess } from "@/lib/interview-permissions";
import { validateJobDescriptionText } from "@/lib/job-description";
import { getStatusesInGroup } from "@/lib/status";

const statusSchema = z.object({
  processId: z.string().min(1),
  status: z.enum([
    "OFFER",
    "FIRST_STEP",
    "NEXT_ROUND",
    "NEXT_STEP",
    "ASSESSMENT",
    "DONE",
    "RESCHEDULE",
    "SKIPPED",
    "FAILED",
    "CANCELED",
    "NOT_HANDLED",
    "NOT_RESCHEDULED",
  ]),
});

const noteSchema = z.object({
  processId: z.string().min(1),
  note: z.string().max(2000),
});

const roundSchema = z.object({
  roundId: z.string().min(1),
  outcome: z.enum([
    "PENDING",
    "PASSED",
    "FAILED",
    "RESCHEDULED",
    "CANCELED",
    "NO_SHOW",
  ]),
  rating: z.number().int().min(1).max(5).nullable(),
  feedback: z.string().max(4000).nullable(),
});

const addRoundSchema = z.object({
  processId: z.string().min(1),
  startAt: z.string().datetime(),
  durationMinutes: z.number().refine((n): n is BookingDuration =>
    (BOOKING_DURATIONS as readonly number[]).includes(n),
  ),
  type: z.enum([
    "HR_RECRUITER",
    "TECH",
    "ASSESSMENT",
    "SYSTEM_DESIGN",
    "BEHAVIORAL",
    "FINAL",
    "PHONE_CALL",
    "OTHER",
  ]),
  phoneCallDirection: z.enum(["INCOMING", "OUTGOING"]).optional(),
  phoneNumber: z.string().max(50).optional(),
  interviewerName: z.string().min(1).max(200),
  clientInterviewerName: z
    .string()
    .min(1, "Client interviewer name is required")
    .max(200),
  clientInterviewerAbout: z
    .string()
    .min(10, "Add a short about for the client interviewer")
    .max(10000),
  meetingLink: z.string().url().optional().or(z.literal("")),
  overrideAvailability: z.boolean().optional(),
});

async function loadProcessForUser(processId: string) {
  const session = await requireSession();
  const process = await prisma.interviewProcess.findUnique({
    where: { id: processId },
    select: { id: true, profileId: true },
  });
  if (!process) throw new Error("Process not found");
  await assertCanAccessProfile(
    session.user.id,
    session.user.role,
    process.profileId,
  );
  return { session, process };
}

export async function updateProcessStatus(input: {
  processId: string;
  status: ProcessStatus;
}) {
  const parsed = statusSchema.parse(input);
  await loadProcessForUser(parsed.processId);
  await prisma.interviewProcess.update({
    where: { id: parsed.processId },
    data: { status: parsed.status },
  });
  revalidatePath("/interviews");
  revalidatePath("/");
}

export async function updateProcessNote(input: {
  processId: string;
  note: string;
}) {
  const parsed = noteSchema.parse(input);
  await loadProcessForUser(parsed.processId);
  await prisma.interviewProcess.update({
    where: { id: parsed.processId },
    data: { note: parsed.note || null },
  });
  revalidatePath("/interviews");
}

const processDetailsSchema = z.object({
  processId: z.string().min(1),
  companyName: z.string().trim().min(1, "Company is required").max(200),
  jobTitle: z.string().trim().min(1, "Job title is required").max(200),
  jobUrl: z
    .string()
    .trim()
    .url("Job link must be a valid URL")
    .or(z.literal("")),
  jobDescription: z.string().max(50000),
  resumeFileUrl: z
    .string()
    .trim()
    .refine(
      (v) =>
        v === "" ||
        v.startsWith("/files/") ||
        v.startsWith("/uploads/resumes/") ||
        /^https?:\/\//i.test(v),
      "Invalid resume link",
    ),
});

export type UpdateProcessDetailsResult = { ok: true } | { ok: false; error: string };

const roundTimeChangesSchema = z.array(z.object({
  roundId: z.string().min(1),
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
})).max(100).refine(
  (rounds) => new Set(rounds.map((round) => round.roundId)).size === rounds.length,
  "Each round may be changed only once",
);
const roundTimesSchema = z.object({
  processId: z.string().min(1),
  rounds: roundTimeChangesSchema,
});
const processEditSchema = processDetailsSchema.extend({
  rounds: roundTimeChangesSchema.default([]),
});

type RoundTimeChanges = z.output<typeof roundTimeChangesSchema>;
type ProcessDetailsUpdate = {
  companyName: string;
  jobTitle: string;
  jobUrl: string | null;
  jobDescription: string | null;
  resumeFileUrl: string | null;
};

export async function updateProcessDetails(
  input: z.input<typeof processEditSchema>,
): Promise<UpdateProcessDetailsResult> {
  const parsed = processEditSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { processId, companyName, jobTitle, jobUrl, jobDescription, resumeFileUrl, rounds } = parsed.data;

  let description: string | null = null;
  if (jobDescription.trim()) {
    const checked = validateJobDescriptionText(jobDescription);
    if (!checked.ok) return { ok: false, error: checked.error };
    description = checked.text;
  }

  return saveProcessEdit(processId, rounds, {
    companyName, jobTitle, jobUrl: jobUrl || null, jobDescription: description, resumeFileUrl: resumeFileUrl || null,
  });
}

/** Standalone rescheduling uses the same locking and validation as a combined edit. */
export async function updateRoundTimes(
  input: z.input<typeof roundTimesSchema>,
): Promise<UpdateProcessDetailsResult> {
  const parsed = roundTimesSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  return saveProcessEdit(parsed.data.processId, parsed.data.rounds);
}

async function saveProcessEdit(
  processId: string,
  rounds: RoundTimeChanges,
  details?: ProcessDetailsUpdate,
): Promise<UpdateProcessDetailsResult> {
  const session = await requireSession();
  const result = await withBookingTransaction<
    { ok: true; oldResume: string | null } | { ok: false; error: string }
  >(async (tx) => {
    const process = await tx.interviewProcess.findUnique({
      where: { id: processId },
      select: {
        id: true,
        profileId: true,
        ownerMemberId: true,
        resumeFileUrl: true,
        rounds: { select: { id: true, startAt: true, endAt: true, interviewerName: true, outcome: true } },
      },
    });
    if (!process) return { ok: false, error: "Interview not found" };
    if (!canEditProcess(session.user, process.ownerMemberId)) {
      return { ok: false, error: "Only the member who added this interview or the CEO can edit it" };
    }
    await assertCanAccessProfile(session.user.id, session.user.role, process.profileId, tx);

    const existing = new Map(process.rounds.map((r) => [r.id, r]));
    const changes: typeof process.rounds = [];
    for (const r of rounds) {
      const current = existing.get(r.roundId);
      if (!current) return { ok: false, error: "Round not found" };
      const startAt = new Date(r.startAt);
      const endAt = new Date(r.endAt);
      if (endAt <= startAt) return { ok: false, error: "Round end must be after its start" };
      if (current.startAt.getTime() !== startAt.getTime() || current.endAt.getTime() !== endAt.getTime()) {
        changes.push({ ...current, startAt, endAt });
      }
    }

    const active = changes.filter((r) => r.outcome !== "CANCELED");
    if (active.length > 0) {
      const names = [...new Set(active.map((r) => r.interviewerName).filter((name) => name.trim()))];
      const scopes: Prisma.RoundWhereInput[] = [
        { process: { profileId: process.profileId } },
        ...names.map((name): Prisma.RoundWhereInput => ({ interviewerName: { equals: name, mode: "insensitive" } })),
      ];
      const others = await tx.round.findMany({
        where: {
          outcome: { not: "CANCELED" },
          id: { notIn: changes.map((r) => r.id) },
          startAt: { lt: new Date(Math.max(...active.map((r) => r.endAt.getTime()))) },
          endAt: { gt: new Date(Math.min(...active.map((r) => r.startAt.getTime()))) },
          OR: scopes,
        },
        select: { startAt: true, endAt: true, interviewerName: true, process: { select: { profileId: true } } },
      });
      for (let i = 0; i < active.length; i++) {
        const c = active[i];
        const overlap = (o: { startAt: Date; endAt: Date }) => rangesOverlap(o.startAt, o.endAt, c.startAt, c.endAt);
        if (others.some((o) => o.process.profileId === process.profileId && overlap(o)) ||
            active.some((o, j) => j !== i && overlap(o))) {
          return { ok: false, error: "New time conflicts with another round" };
        }
        if (c.interviewerName.trim() && others.some((o) =>
          o.interviewerName.toLowerCase() === c.interviewerName.toLowerCase() && overlap(o)
        )) {
          return { ok: false, error: "This interviewer is already booked for the new time" };
        }
      }
    }

    // Everything above this point validates before any writes. Both writes use
    // the same transaction, so an unexpected write failure also rolls back both.
    for (const { id, startAt, endAt } of changes) {
      await tx.round.update({ where: { id }, data: { startAt, endAt } });
    }
    if (details) {
      await tx.interviewProcess.update({ where: { id: process.id }, data: details });
    }
    return { ok: true, oldResume: details && process.resumeFileUrl !== details.resumeFileUrl ? process.resumeFileUrl : null };
  });

  if (!result.ok) return result;
  if (result.oldResume) {
    try {
      await deleteStoredFileByUrl(result.oldResume);
    } catch {
      /* best-effort; do not delete any file until the edit commits */
    }
  }
  revalidatePath("/interviews");
  revalidatePath("/meetings");
  revalidatePath("/availability");
  revalidatePath("/");
  return { ok: true };
}

export async function deleteProcess(processId: string) {
  z.string().min(1).parse(processId);
  await loadProcessForUser(processId);
  await prisma.interviewProcess.delete({ where: { id: processId } });
  revalidatePath("/interviews");
  revalidatePath("/");
}

export async function updateRound(input: {
  roundId: string;
  outcome: RoundOutcome;
  rating: number | null;
  feedback: string | null;
}) {
  const parsed = roundSchema.parse(input);
  const session = await requireSession();
  const round = await prisma.round.findUnique({
    where: { id: parsed.roundId },
    include: { process: { select: { id: true, profileId: true, status: true } } },
  });
  if (!round) throw new Error("Round not found");
  await assertCanGiveRoundFeedback(
    session.user.id,
    session.user.role,
    round.process.profileId,
  );

  const feedback = parsed.feedback?.trim() ? parsed.feedback.trim() : null;
  const completed = roundHasRatingAndFeedback({
    rating: parsed.rating,
    feedback,
  });
  const leaveTerminalStatus = new Set<ProcessStatus>([
    ...getStatusesInGroup("OFFER"),
    ...getStatusesInGroup("CLOSED"),
  ]).has(round.process.status);
  const outcome =
    completed && parsed.outcome === "PENDING" && !leaveTerminalStatus
      ? "PASSED"
      : parsed.outcome;
  const markDone = completed && outcome === "PASSED" && !leaveTerminalStatus;

  await withBookingTransaction(async (tx) => {
    if (outcome !== "CANCELED") {
      const current = await tx.round.findUnique({
        where: { id: parsed.roundId },
        select: { outcome: true, startAt: true, endAt: true },
      });
      if (!current) throw new Error("Round not found");
      // Reopening a canceled round makes its timeslot occupied again.
      if (current.outcome === "CANCELED") {
        const conflict = await tx.round.findFirst({
          where: {
            id: { not: parsed.roundId },
            outcome: { not: "CANCELED" },
            process: { profileId: round.process.profileId },
            startAt: { lt: current.endAt },
            endAt: { gt: current.startAt },
          },
          select: { id: true },
        });
        if (conflict) throw new Error("Time slot conflicts with an existing round");
      }
    }

    await tx.round.update({
      where: { id: parsed.roundId },
      data: {
        outcome,
        rating: parsed.rating,
        feedback,
      },
    });
    if (markDone) {
      await tx.interviewProcess.update({
        where: { id: round.process.id },
        data: { status: "DONE" },
      });
    }
  });
  revalidatePath("/interviews");
  revalidatePath("/meetings");
  revalidatePath("/");
}

export type AddRoundResult =
  | { ok: true; roundId: string }
  | { ok: false; error: string };

export async function addRoundToProcess(
  input: z.infer<typeof addRoundSchema>,
): Promise<AddRoundResult> {
  const parsed = addRoundSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const session = await requireSession();
  const data = parsed.data;

  if (data.overrideAvailability && session.user.role !== "ADMIN") {
    return { ok: false, error: "Only admins can override availability" };
  }

  const startAt = new Date(data.startAt);
  const endAt = addMinutes(startAt, data.durationMinutes);

  try {
    const { process } = await loadProcessForUser(data.processId);

    const roundId = await withBookingTransaction(async (tx) => {
      const profile = await tx.profile.findUnique({
        where: { id: process.profileId },
        include: {
          availabilityRules: true,
          availabilityOverrides: true,
        },
      });
      if (!profile) throw new Error("Profile not found");

      const overlapping = await tx.round.findMany({
        where: {
          outcome: { not: "CANCELED" },
          process: { profileId: process.profileId },
          startAt: { lt: endAt },
          endAt: { gt: startAt },
        },
        select: { startAt: true, endAt: true },
      });
      if (
        overlapping.some((r) =>
          rangesOverlap(r.startAt, r.endAt, startAt, endAt),
        )
      ) {
        throw new Error("Time slot conflicts with an existing round");
      }

      if (!data.overrideAvailability) {
        const localDateKey = zonedDateKey(startAt, profile.timezone);
        const busy = await tx.round.findMany({
          where: {
            outcome: { not: "CANCELED" },
            process: { profileId: process.profileId },
          },
          select: { startAt: true, endAt: true },
        });
        const open = getOpenIntervalsForDay({
          dateKey: localDateKey,
          timeZone: profile.timezone,
          rules: profile.availabilityRules.map((r) => ({
            weekday: r.weekday,
            startMinute: r.startMinute,
            endMinute: r.endMinute,
          })),
          overrides: profile.availabilityOverrides.map((o) => ({
            date: calendarDateKey(o.date),
            startMinute: o.startMinute,
            endMinute: o.endMinute,
            type: o.type,
          })),
          busy,
        });
        const slots = getBookableSlots(open, data.durationMinutes);
        if (!slots.some((s) => s.getTime() === startAt.getTime())) {
          throw new Error(
            "Selected time is outside availability. Admins can enable override.",
          );
        }
      }

      const existingRounds = await tx.round.findMany({
        where: { processId: data.processId },
        select: { roundNumber: true },
      });
      const nextNumber =
        existingRounds.reduce((max, r) => Math.max(max, r.roundNumber), 0) + 1;

      const round = await tx.round.create({
        data: {
          processId: data.processId,
          roundNumber: nextNumber,
          type: data.type as RoundType,
          startAt,
          endAt,
          interviewerName: data.interviewerName,
          clientInterviewerName: data.clientInterviewerName.trim(),
          clientInterviewerAbout: data.clientInterviewerAbout.trim(),
          meetingLink:
            data.type === "PHONE_CALL" ? null : data.meetingLink || null,
          phoneCallDirection:
            data.type === "PHONE_CALL"
              ? (data.phoneCallDirection ?? "INCOMING")
              : null,
          phoneNumber:
            data.type === "PHONE_CALL" && data.phoneCallDirection === "OUTGOING"
              ? data.phoneNumber?.trim() || null
              : null,
          bookedById: session.user.id,
          outcome: "PENDING",
        },
      });
      return round.id;
    });

    revalidatePath("/interviews");
    revalidatePath("/meetings");
    revalidatePath("/availability");
    revalidatePath("/");
    return { ok: true, roundId };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to add round",
    };
  }
}
