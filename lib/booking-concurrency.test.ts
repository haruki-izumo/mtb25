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
});
