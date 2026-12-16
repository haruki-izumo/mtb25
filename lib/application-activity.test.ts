import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { activityDate, activityTimeZone, getActivityHours, getApplicationActivity, validActivityDate } from "./application-activity";
import { activityHref } from "./application-activity-navigation";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.CHAT_TEST_DATABASE_URL || "postgresql://test:test@127.0.0.1:1/unused" }) };
});

describe("application activity dates", () => {
  it("uses the account calendar for today, including close to UTC midnight", () => {
    const now = new Date("2026-12-17T02:05:00Z");
    expect(activityDate(undefined, "America/New_York", now)).toEqual({ today: "2026-12-16", date: "2026-12-16" });
    expect(activityDate("2026-12-10", "America/New_York", now)).toEqual({ today: "2026-12-16", date: "2026-12-10" });
  });

  it("rejects normalized invalid dates and falls back safely from an invalid timezone", () => {
    for (const date of ["2026-02-29", "2026-04-31", "2026-01-00", "2026-13-01", "2026-1-04"]) expect(validActivityDate(date)).toBe(false);
    expect(validActivityDate("2028-02-29")).toBe(true);
    expect(activityTimeZone("not-a-real-timezone")).toBe("America/New_York");
  });

  it("creates 23 or 25 distinct actual hours during daylight-saving transitions", () => {
    const spring = getActivityHours("2026-03-08", "America/New_York");
    expect(spring.hours).toHaveLength(23);
    expect(spring.hours.map((hour) => hour.clock)).not.toContain("02:00");
    expect(spring.start.toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(spring.end.toISOString()).toBe("2026-03-09T04:00:00.000Z");
    const fall = getActivityHours("2026-11-01", "America/New_York");
    expect(fall.hours).toHaveLength(25);
    expect(fall.hours.filter((hour) => hour.clock === "01:00").map((hour) => hour.offset)).toEqual(["-04:00", "-05:00"]);
    expect(fall.hours[0].start.toISOString()).toBe("2026-11-01T04:00:00.000Z");
  });

  it("preserves midnight hour selection and escapes profile IDs in navigation", () => {
    expect(activityHref({ profileId: "a&b", date: "2026-11-01", hour: 0 })).toBe("/applications/activity?profileId=a%26b&date=2026-11-01&hour=0");
    expect(activityHref({ profileId: "a" })).toBe("/applications/activity?profileId=a");
  });
});

describe.skipIf(!process.env.CHAT_TEST_DATABASE_URL)("application activity on PostgreSQL", () => {
  const prefix = "activity_test_" + crypto.randomUUID();
  const [analyst, other] = ["analyst", "other"].map((id) => prefix + "_" + id);
  const [first, second] = ["one", "two"].map((id) => prefix + "_" + id);
  const profileData = (id: string) => ({
    id, code: id, displayName: "Synthetic profile", fullName: "Synthetic profile", email: id + "@example.invalid",
    country: "US", timezone: "America/New_York",
  });
  const params = { userId: analyst, role: "MEMBER" as const, timeZone: "America/New_York", date: "2026-11-01", page: 1 };

  beforeAll(async () => {
    const url = new URL(process.env.CHAT_TEST_DATABASE_URL!);
    if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.endsWith("_chat_test")) {
      throw new Error("Activity tests require a dedicated loopback database ending in _chat_test.");
    }
    await prisma.user.createMany({ data: [analyst, other].map((id) => ({
      id, name: id, email: id + "@example.invalid", passwordHash: "fixture-not-a-password", role: "MEMBER",
    })) });
    await prisma.profile.create({ data: { ...profileData(first), assignedMembers: { connect: { id: analyst } } } });
    await prisma.profile.create({ data: { ...profileData(second), assignedMembers: { connect: { id: other } }, interviewerId: analyst } });
    await prisma.application.createMany({ data: [
      { profileId: first, company: "Outside prior day", createdAt: new Date("2026-11-01T03:59:59.999Z") },
      { profileId: first, company: "Midnight", createdAt: new Date("2026-11-01T04:00:00.000Z") },
      { profileId: first, company: "First 1 AM", createdAt: new Date("2026-11-01T05:30:00Z"), appliedAt: new Date("2026-11-03T05:00:00Z") },
      { profileId: first, company: "Second 1 AM", createdAt: new Date("2026-11-01T06:00:00Z") },
      { profileId: first, company: "Last minute", createdAt: new Date("2026-11-02T04:59:59.999Z") },
      { profileId: first, company: "Tomorrow", createdAt: new Date("2026-11-02T05:00:00.000Z") },
      { profileId: second, company: "Unassigned profile", createdAt: new Date("2026-11-01T05:00:00Z") },
    ].map((row) => ({ ...row, jobTitle: "Synthetic role" })) });
  });

  afterAll(async () => {
    const url = new URL(process.env.CHAT_TEST_DATABASE_URL!);
    if (["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname.endsWith("_chat_test")) {
      await prisma.profile.deleteMany({ where: { id: { in: [first, second] } } });
      await prisma.user.deleteMany({ where: { id: { in: [analyst, other] } } });
    }
    await prisma.$disconnect();
  });

  it("counts created records by profile, isolates midnight edges, and separates repeated hours", async () => {
    const result = await getApplicationActivity({ ...params });
    expect(result?.profile?.id).toBe(first);
    expect(result?.total).toBe(4);
    expect(result?.hours).toHaveLength(25);
    expect(result?.hours.map((bucket) => bucket.count)).toEqual([1, 1, 1, ...Array(21).fill(0), 1]);
    expect(result?.rows.map((row) => row.company)).toEqual(["Last minute", "Second 1 AM", "First 1 AM", "Midnight"]);
  });

  it("drills into one hour while preserving the all-day chart and protects unauthorized profiles", async () => {
    const result = await getApplicationActivity({ ...params, profileId: first, hour: "2", page: 77 });
    expect(result?.total).toBe(4);
    expect(result?.visibleTotal).toBe(1);
    expect(result?.page).toBe(1);
    expect(result?.rows.map((row) => row.company)).toEqual(["Second 1 AM"]);
    expect(await getApplicationActivity({ ...params, profileId: second })).toBeNull();
    expect((await getApplicationActivity({ ...params, role: "INTERVIEWER", profileId: second }))?.total).toBe(1);
    expect(await getApplicationActivity({ ...params, role: "INTERVIEWER", profileId: first })).toBeNull();
  });
});
