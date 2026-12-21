import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Opt in with an isolated, migrated local PostgreSQL database named booking_test.
const testUrl = process.env.BOOKING_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      url.pathname !== "/booking_test" ||
      url.search !== "") {
    throw new Error("Booking tests require a disposable local booking_test database");
  }
}

const auth = vi.hoisted(() => ({ userId: "" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({
  requireSession: async () => ({ user: { id: auth.userId, role: "ADMIN" } }),
  assertCanAccessProfile: vi.fn(),
  assertCanGiveRoundFeedback: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: new PrismaClient({ datasourceUrl: testUrl }),
}));

describe.skipIf(!testUrl)("concurrent round scheduling on PostgreSQL", () => {
  let db: PrismaClient;
  let profileId: string;
  let processId: string;
  const suffix = randomUUID();
  const slot = "2026-12-15T13:00:00.000Z";
  const adjacent = "2026-12-15T13:30:00.000Z";
  const input = {
    startAt: slot,
    durationMinutes: 30,
    type: "TECH",
    interviewerName: "Test interviewer",
    clientInterviewerName: "Client interviewer",
    clientInterviewerAbout: "Synthetic booking concurrency test.",
    overrideAvailability: true,
  } as const;

  beforeAll(async () => {
    db = (await import("@/lib/prisma")).prisma;
    const user = await db.user.create({
      data: {
        name: "Booking fixture",
        email: `${suffix}@example.test`,
        role: "ADMIN",
        passwordHash: "fixture-not-for-login",
      },
    });
    auth.userId = user.id;
    const profile = await db.profile.create({
      data: {
        code: suffix,
        displayName: "Booking fixture",
        fullName: "Booking fixture",
        email: user.email,
        country: "US",
        timezone: "UTC",
      },
    });
    profileId = profile.id;
    const process = await db.interviewProcess.create({
      data: {
        profileId,
        ownerMemberId: user.id,
        companyName: "Booking fixture",
        jobTitle: "Engineer",
        status: "NEXT_STEP",
      },
    });
    processId = process.id;
  });

  afterAll(async () => {
    if (!db) return;
    try {
      if (profileId) await db.profile.delete({ where: { id: profileId } });
      if (auth.userId) await db.user.delete({ where: { id: auth.userId } });
    } finally {
      await db.$disconnect();
    }
  });

  it("accepts only one concurrent booking for an overlapping slot and allows an adjacent booking", async () => {
    const { bookRound } = await import("@/app/actions/booking");
    const { addRoundToProcess, updateRoundTimes } = await import("@/app/actions/interviews");
    const results = await Promise.all([
      bookRound({ ...input, processId, profileId }),
      addRoundToProcess({ ...input, processId }),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toEqual({
      ok: false,
      error: "Time slot conflicts with an existing round",
    });
    const adjacentResult = await addRoundToProcess({ ...input, processId, startAt: adjacent });
    expect(adjacentResult.ok).toBe(true);
    if (!adjacentResult.ok) return;
    expect(await updateRoundTimes({
      processId,
      rounds: [{ roundId: adjacentResult.roundId, startAt: slot, endAt: adjacent }],
    })).toEqual({ ok: false, error: "New time conflicts with another round" });
    expect(await db.round.count({ where: { processId } })).toBe(2);
  });

  it("saves interview edits atomically and checks the same interviewer across profiles", async () => {
    const { updateProcessDetails } = await import("@/app/actions/interviews");
    const { getInterviewProcesses } = await import("@/lib/interviews-data");
    const otherProfile = await db.profile.create({ data: {
      code: `${suffix}-external`, displayName: "Other profile", fullName: "Other profile",
      email: `${suffix}-external@example.test`, country: "US", timezone: "UTC",
    } });
    try {
      const fixtureTime = "2090-01-02T13:00:00.000Z";
      const conflictTime = "2090-01-03T13:00:00.000Z";
      const freeTime = "2090-01-03T14:00:00.000Z";
      const hourLater = (time: string) => new Date(Date.parse(time) + 3600000);
      const makeProcess = (profileId: string, companyName: string) => db.interviewProcess.create({ data: {
        profileId, companyName, jobTitle: "Engineer", status: "FIRST_STEP", ownerMemberId: auth.userId,
      } });
      const ours = await makeProcess(profileId, "Original company");
      const external = await makeProcess(otherProfile.id, "External company");
      const canceled = await makeProcess(profileId, "Canceled company");
      const round = (type: "TECH" | "HR_RECRUITER", roundNumber: number, when: string) => ({
        type, roundNumber, startAt: new Date(when), endAt: hourLater(when),
        interviewerName: "Shared fixture interviewer", bookedById: auth.userId,
      });
      const original = await db.round.create({ data: { ...round("TECH", 1, fixtureTime), processId: ours.id } });
      await db.round.create({ data: { ...round("HR_RECRUITER", 2, "2090-01-03T10:00:00.000Z"), processId: ours.id } });
      await db.round.create({ data: { ...round("TECH", 1, conflictTime),
        processId: external.id, interviewerName: "shared fixture interviewer" } });
      await db.round.create({ data: { ...round("TECH", 1, "2090-01-04T13:00:00.000Z"),
        processId: canceled.id, outcome: "CANCELED" } });

      const filtered = await getInterviewProcesses(auth.userId, "ADMIN", {
        range: "custom", from: "2090-01-03", to: "2090-01-03", roundType: "TECH",
      }, "UTC");
      expect(filtered.map((process) => process.id)).toEqual([external.id]);
      const canceledResult = await getInterviewProcesses(auth.userId, "ADMIN", { processId: canceled.id }, "UTC");
      expect(canceledResult[0]?.nextRoundAt).toBeNull();

      const edit = (startAt: string, companyName: string) => updateProcessDetails({
        processId: ours.id, companyName, jobTitle: "Engineer",
        jobUrl: "", jobDescription: "", resumeFileUrl: "",
        rounds: [{ roundId: original.id, startAt, endAt: hourLater(startAt).toISOString() }],
      });
      expect(await edit(conflictTime, "Should not save")).toEqual({
        ok: false, error: "This interviewer is already booked for the new time",
      });
      expect(await edit(freeTime, "x".repeat(201))).toMatchObject({ ok: false });
      expect((await db.round.findUniqueOrThrow({ where: { id: original.id } })).startAt.toISOString()).toBe(fixtureTime);
      expect((await db.interviewProcess.findUniqueOrThrow({ where: { id: ours.id } })).companyName).toBe("Original company");
      expect(await edit(freeTime, "Updated company")).toEqual({ ok: true });
      expect((await db.round.findUniqueOrThrow({ where: { id: original.id } })).startAt.toISOString()).toBe(freeTime);
      expect((await db.interviewProcess.findUniqueOrThrow({ where: { id: ours.id } })).companyName).toBe("Updated company");
    } finally {
      await db.profile.delete({ where: { id: otherProfile.id } });
    }
  });

});
