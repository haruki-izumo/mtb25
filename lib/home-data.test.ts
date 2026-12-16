import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findProcesses: vi.fn(),
  findNextRound: vi.fn(),
  findRounds: vi.fn(),
  findAnnouncements: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    interviewProcess: { findMany: mocks.findProcesses },
    round: { findFirst: mocks.findNextRound, findMany: mocks.findRounds },
    announcement: { findMany: mocks.findAnnouncements },
  },
}));

vi.mock("@/lib/daily-bid-alerts", () => ({ getMissedDailyBidPlans: async () => [] }));

import { getHomeDashboardData } from "@/lib/home-data";

const timeZone = "America/New_York";

function roundRanges() {
  return mocks.findRounds.mock.calls.map(([args]) => [
    args.where.startAt.gte.toISOString(),
    args.where.startAt.lte.toISOString(),
  ]);
}

describe("Home dashboard account calendar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mocks.findProcesses.mockResolvedValue([]);
    mocks.findNextRound.mockResolvedValue(null);
    mocks.findRounds.mockResolvedValue([]);
    mocks.findAnnouncements.mockResolvedValue([]);
  });

  afterEach(() => vi.useRealTimers());

  it("uses the account day and week when UTC has already rolled into Sunday", async () => {
    vi.setSystemTime(new Date("2026-03-08T02:00:00Z")); // Saturday in New York

    await getHomeDashboardData("viewer", "ADMIN", timeZone);

    expect(roundRanges()).toEqual([
      ["2026-03-07T05:00:00.000Z", "2026-03-08T04:59:59.999Z"],
      ["2026-03-01T05:00:00.000Z", "2026-03-08T04:59:59.999Z"],
      ["2026-02-22T05:00:00.000Z", "2026-03-01T04:59:59.999Z"],
    ]);
  });

  it("handles a 23-hour spring-forward day without shifting adjacent weeks", async () => {
    vi.setSystemTime(new Date("2026-03-08T17:00:00Z"));

    await getHomeDashboardData("viewer", "ADMIN", timeZone);

    expect(roundRanges()).toEqual([
      ["2026-03-08T05:00:00.000Z", "2026-03-09T03:59:59.999Z"],
      ["2026-03-08T05:00:00.000Z", "2026-03-15T03:59:59.999Z"],
      ["2026-03-01T05:00:00.000Z", "2026-03-08T04:59:59.999Z"],
    ]);
  });

  it("handles a 25-hour fall-back day and preserves the upcoming-round instant", async () => {
    const now = new Date("2026-11-01T17:00:00Z");
    vi.setSystemTime(now);

    await getHomeDashboardData("viewer", "ADMIN", timeZone);

    expect(roundRanges()).toEqual([
      ["2026-11-01T04:00:00.000Z", "2026-11-02T04:59:59.999Z"],
      ["2026-11-01T04:00:00.000Z", "2026-11-08T04:59:59.999Z"],
      ["2026-10-25T04:00:00.000Z", "2026-11-01T03:59:59.999Z"],
    ]);
    expect(mocks.findNextRound.mock.calls[0][0].where.startAt).toEqual({ gte: now });
  });
});
