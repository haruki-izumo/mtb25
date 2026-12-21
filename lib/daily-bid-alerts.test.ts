import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { bidCountHref, getCountedDailyBidApplications, getMissedDailyBidPlans } from "./daily-bid-alerts";
import { bidPlanCalendar, bidPlanTimeZone, dailyBidTargetSchema } from "./daily-bid-plan";

import { getMemberBidPlanSettings } from "./member-bid-plan-settings";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.CHAT_TEST_DATABASE_URL || "postgresql://test:test@127.0.0.1:1/unused" }) };
});

describe("daily bid plan settings", () => {
  it("allows zero to disable, and only bounded whole-number targets", () => {
    for (const n of [0, 1, 10_000]) expect(dailyBidTargetSchema.safeParse(n).success).toBe(true);
    for (const n of [-1, 1.1, 10_001, NaN, "3"]) expect(dailyBidTargetSchema.safeParse(n).success).toBe(false);
  });

  it("uses the profile calendar across midnight and daylight saving", () => {
    const day = bidPlanCalendar(new Date("2026-11-02T05:30:00Z"), "America/New_York");
    expect(day.yesterday).toBe("2026-11-01");
    expect(day.yesterdayStart.toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(day.todayStart.toISOString()).toBe("2026-11-02T05:00:00.000Z");
    expect(day.tomorrowStart.toISOString()).toBe("2026-11-03T05:00:00.000Z");
    expect(bidPlanTimeZone("not a timezone")).toBe("America/New_York");
  });
});

describe.skipIf(!process.env.CHAT_TEST_DATABASE_URL)("private missed bid alerts on PostgreSQL", () => {
  const prefix = "bid_test_" + crypto.randomUUID();
  const [manager, other, coworker] = ["manager", "other", "coworker"].map((suffix) => prefix + suffix);
  const profiles = ["missed", "met", "future", "off", "outside"].map((suffix) => prefix + suffix);
  const [missed, met, future, off, outside] = profiles;
  const now = new Date("2026-11-02T05:30:00Z");
  const dayStart = new Date("2026-11-01T04:00:00Z");
  const todayStart = new Date("2026-11-02T05:00:00Z");

  function safeDatabase() {
    const url = new URL(process.env.CHAT_TEST_DATABASE_URL!);
    return ["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname.endsWith("_chat_test");
  }

  beforeAll(async () => {
    if (!safeDatabase()) throw new Error("Requires a disposable loopback _chat_test database.");
    await prisma.user.createMany({ data: [manager, other, coworker].map((id) => ({
      id, name: id, email: id + "@example.invalid", passwordHash: "fixture-not-a-password", role: "MEMBER",
    })) });
    for (const id of profiles) {
      await prisma.profile.create({ data: {
        id, code: id, displayName: id, fullName: id, email: id + "@example.invalid",
        country: "US", timezone: "America/New_York", interviewerId: manager,
        assignedMembers: { connect: id === outside ? [{ id: other }] : id === missed ? [{ id: manager }, { id: coworker }] : [{ id: manager }] },
      } });
    }
    await prisma.memberDailyBidPlan.createMany({ data: [
      { profileId: missed, target: 5, effectiveFrom: dayStart },
      { profileId: missed, target: 0, effectiveFrom: todayStart },
      { profileId: met, target: 1, effectiveFrom: dayStart },
      { profileId: future, target: 8, effectiveFrom: todayStart },
      { profileId: off, target: 0, effectiveFrom: dayStart },
      { profileId: outside, target: 1, effectiveFrom: dayStart },
      { profileId: missed, target: 3, effectiveFrom: dayStart, memberId: coworker },
      { profileId: missed, target: 7, effectiveFrom: dayStart, memberId: other },
    ].map((row) => ({ ...row, memberId: row.memberId ?? (row.profileId === outside ? other : manager) })) });
    await prisma.application.createMany({ data: [
      { profileId: missed, submitted: true, submittedAt: dayStart, createdAt: new Date("2026-10-28T15:00:00Z") },
      { profileId: missed, submitted: true, appliedAt: new Date("2026-11-01T06:30:00Z") },
      { profileId: missed, submitted: true, createdAt: new Date(todayStart.getTime() - 1) },
      { profileId: missed, submitted: true, submittedAt: todayStart, appliedAt: dayStart },
      { profileId: missed, submitted: false, appliedAt: dayStart },
      { profileId: met, submitted: false, appliedAt: dayStart },
      { profileId: missed, submitted: true, appliedAt: dayStart, ownerId: coworker },
      { profileId: missed, submitted: true, appliedAt: dayStart, ownerId: null },
      // Creation is inside the day, but the explicit application time wins.
      { profileId: missed, submitted: false, appliedAt: todayStart, createdAt: dayStart },
      { profileId: missed, submitted: false, createdAt: todayStart },
    ].map((row, i) => ({ ownerId: manager, ...row, company: "Synthetic " + i, jobTitle: "Synthetic role" })) });
  });

  afterAll(async () => {
    if (safeDatabase()) {
      await prisma.profile.deleteMany({ where: { id: { in: profiles } } });
      await prisma.user.deleteMany({ where: { id: { in: [manager, other, coworker] } } });
    }
    await prisma.$disconnect();
  });

  it("counts all dated applications for a fully elapsed day against the original target", async () => {
    expect(await getMissedDailyBidPlans(manager, "MEMBER", now)).toEqual([
      expect.objectContaining({ profileId: missed, memberId: manager, target: 5, actual: 4, date: "2026-11-01" }),
    ]);
    expect(await getMissedDailyBidPlans(manager, "MEMBER", new Date(todayStart.getTime() - 1))).toEqual([]);
  });

  it("scopes zero-bid alerts to administrators and the assigned member, excluding interviewers", async () => {
    const adminAlerts = await getMissedDailyBidPlans("ignored-admin-id", "ADMIN", now);
    expect(adminAlerts.filter((a) => profiles.includes(a.profileId))).toHaveLength(3);
    expect(adminAlerts).toEqual(expect.arrayContaining([
      expect.objectContaining({ profileId: missed, memberId: manager, actual: 4, target: 5 }),
      expect.objectContaining({ profileId: missed, memberId: coworker, actual: 1, target: 3 }),
      expect.objectContaining({ profileId: outside, memberId: other, actual: 0 }),
    ]));
    expect(await getMissedDailyBidPlans(coworker, "MEMBER", now)).toEqual([
      expect.objectContaining({ profileId: missed, memberId: coworker, actual: 1, target: 3 }),
    ]);
    expect(await getMissedDailyBidPlans(other, "MEMBER", now)).toEqual([expect.objectContaining({ profileId: outside, actual: 0 })]);
    expect(await getMissedDailyBidPlans(manager, "INTERVIEWER", now)).toEqual([]);
  });

  it("reconciles an alert with exactly the eligible rows, including DST and creation fallback", async () => {
    const [alert] = await getMissedDailyBidPlans(manager, "MEMBER", now);
    const link = new URL(bidCountHref(alert), "https://example.invalid");
    expect(link.pathname).toBe("/applications/bid-count");
    const result = await getCountedDailyBidApplications({
      userId: manager, role: "MEMBER", profileId: link.searchParams.get("profileId")!,
      memberId: link.searchParams.get("memberId")!, date: link.searchParams.get("date")!, now, page: 1,
    });
    expect(result).toMatchObject({ total: alert.actual, target: alert.target, timeZone: alert.timeZone });
    expect(result?.rows.map((row) => row.company).sort()).toEqual(["Synthetic 1", "Synthetic 2", "Synthetic 3", "Synthetic 4"]);
  });

  it("enforces alert visibility on direct links and handles zero counts", async () => {
    const query = { profileId: missed, memberId: manager, date: "2026-11-01", page: 1, now };
    expect(await getCountedDailyBidApplications({ ...query, userId: coworker, role: "MEMBER" })).toBeNull();
    expect(await getCountedDailyBidApplications({ ...query, userId: manager, role: "INTERVIEWER" })).toBeNull();
    expect(await getCountedDailyBidApplications({ ...query, userId: manager, role: "MEMBER", profileId: outside })).toBeNull();
    expect(await getCountedDailyBidApplications({ ...query, userId: manager, role: "MEMBER", date: "2026-11-02" })).toBeNull();
    expect(await getCountedDailyBidApplications({ ...query, userId: manager, role: "MEMBER", date: "2026-11-31" })).toBeNull();
    expect(await getCountedDailyBidApplications({ ...query, userId: "admin", role: "ADMIN" })).toMatchObject({ total: 4 });
    expect(await getCountedDailyBidApplications({
      ...query, profileId: outside, memberId: other, userId: "admin", role: "ADMIN",
    })).toMatchObject({ total: 0, target: 1, rows: [] });
  });

  it("loads independent settings and preserves scheduled revisions without duplicating a member", async () => {
    const settings = await getMemberBidPlanSettings(missed, "America/New_York", [
      { id: manager, name: "Manager" }, { id: coworker, name: "Coworker" },
    ], new Date(dayStart.getTime() + 1));
    expect(settings.members).toEqual([
      { memberId: manager, name: "Manager", currentTarget: 5, scheduled: { target: 0, date: "2026-11-02" } },
      { memberId: coworker, name: "Coworker", currentTarget: 3, scheduled: null },
    ]);
  });
});
