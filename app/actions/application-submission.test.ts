import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  applications: { findFirst: vi.fn(), updateMany: vi.fn(), groupBy: vi.fn() },
  profiles: { findMany: vi.fn() },
  plans: { findMany: vi.fn() },
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/auth-helpers", () => ({ requireSession: mocks.requireSession }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    application: mocks.applications,
    profile: mocks.profiles,
    memberDailyBidPlan: mocks.plans,
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { getMissedDailyBidPlans } from "@/lib/daily-bid-alerts";
import { updateApplicationSubmission } from "@/app/actions/applications";

const now = new Date("2026-12-18T15:00:00Z");
const listed = new Date("2026-12-18T04:30:00Z"); // Dec 17 in New York, Dec 18 UTC.
const stale = new Date("2026-12-15T20:00:00Z");
const memberScope = {
  id: "app",
  ownerId: "member",
  profile: { assignedMembers: { some: { id: "member" } } },
};

describe("Applications submission confirmation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(now);
    mocks.requireSession.mockResolvedValue({ user: { id: "member", role: "MEMBER" } });
    mocks.applications.findFirst.mockResolvedValue({
      submitted: false, appliedAt: listed, createdAt: stale,
    });
    mocks.applications.updateMany.mockResolvedValue({ count: 1 });
  });
  afterEach(() => vi.useRealTimers());

  it("uses the listed applied timestamp only after explicit confirmation", async () => {
    expect(await updateApplicationSubmission({ applicationId: "app", action: "confirm-listed" })).toEqual({ ok: true });
    expect(mocks.applications.findFirst).toHaveBeenCalledWith({
      where: memberScope,
      select: { submitted: true, appliedAt: true, createdAt: true },
    });
    expect(mocks.applications.updateMany).toHaveBeenCalledWith({
      where: { ...memberScope, submitted: false },
      data: { submitted: true, submittedAt: listed },
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/applications");
  });

  it("uses creation time for a confirmed listed-time row without an applied timestamp", async () => {
    mocks.applications.findFirst.mockResolvedValueOnce({ submitted: false, appliedAt: null, createdAt: listed });
    await updateApplicationSubmission({ applicationId: "app", action: "confirm-listed" });
    expect(mocks.applications.updateMany.mock.calls[0][0].data.submittedAt).toEqual(listed);
  });

  it("records the current time without altering the existing application status", async () => {
    expect(await updateApplicationSubmission({ applicationId: "app", action: "confirm-now" })).toEqual({ ok: true });
    expect(mocks.applications.updateMany.mock.calls[0][0].data).toEqual({ submitted: true, submittedAt: now });
  });

  it("keeps the previous confirmation timestamp on a repeated confirmation", async () => {
    mocks.applications.findFirst.mockResolvedValueOnce({ submitted: true, appliedAt: listed, createdAt: stale });
    expect(await updateApplicationSubmission({ applicationId: "app", action: "confirm-now" })).toEqual({ ok: true });
    expect(mocks.applications.updateMany).not.toHaveBeenCalled();
  });

  it("clears submission only when explicitly undone", async () => {
    mocks.applications.findFirst.mockResolvedValueOnce({ submitted: true, appliedAt: listed, createdAt: stale });
    expect(await updateApplicationSubmission({ applicationId: "app", action: "undo" })).toEqual({ ok: true });
    expect(mocks.applications.updateMany).toHaveBeenCalledWith({
      where: { ...memberScope, submitted: true },
      data: { submitted: false, submittedAt: null },
    });
  });

  it("blocks an interviewer before reading or writing a record", async () => {
    mocks.requireSession.mockResolvedValueOnce({ user: { id: "interviewer", role: "INTERVIEWER" } });
    expect(await updateApplicationSubmission({ applicationId: "app", action: "confirm-now" })).toEqual({
      ok: false, error: "Not permitted",
    });
    expect(mocks.applications.findFirst).not.toHaveBeenCalled();
    expect(mocks.applications.updateMany).not.toHaveBeenCalled();
  });

  it("cannot confirm a coworker's or unassigned application as a member", async () => {
    mocks.applications.findFirst.mockResolvedValueOnce(null);
    expect(await updateApplicationSubmission({ applicationId: "app", action: "confirm-now" })).toEqual({
      ok: false, error: "Application not found",
    });
    expect(mocks.applications.findFirst.mock.calls[0][0].where).toEqual(memberScope);
    expect(mocks.applications.updateMany).not.toHaveBeenCalled();
  });

  it("allows administrators to confirm only attributable records", async () => {
    mocks.requireSession.mockResolvedValueOnce({ user: { id: "admin", role: "ADMIN" } });
    expect(await updateApplicationSubmission({ applicationId: "app", action: "confirm-now" })).toEqual({ ok: true });
    expect(mocks.applications.updateMany.mock.calls[0][0].where).toEqual({
      id: "app", ownerId: { not: null }, submitted: false,
    });
  });

  it("does not confirm a future listed date", async () => {
    mocks.applications.findFirst.mockResolvedValueOnce({
      submitted: false, appliedAt: new Date("2026-12-19T15:00:00Z"), createdAt: stale,
    });
    expect(await updateApplicationSubmission({ applicationId: "app", action: "confirm-listed" })).toEqual({
      ok: false, error: "The listed application time is in the future",
    });
    expect(mocks.applications.updateMany).not.toHaveBeenCalled();
  });

  it("keeps drafts out, then counts a newly confirmed bid for its owner and previous profile-local day", async () => {
    const row = {
      ownerId: "member", profileId: "east",
      submitted: false, submittedAt: null as Date | null, appliedAt: listed, createdAt: stale,
    };
    mocks.profiles.findMany.mockResolvedValue([{ id: "east", timezone: "America/New_York" }]);
    mocks.plans.findMany.mockResolvedValue([
      {
        profileId: "east", memberId: "member", target: 3, member: { name: "Member" },
        profile: { code: "01", displayName: "East", assignedMembers: [{ id: "member" }] },
      },
    ]);
    mocks.applications.findFirst.mockImplementation(async () => row);
    mocks.applications.updateMany.mockImplementation(async ({ data }) => {
      Object.assign(row, data);
      return { count: 1 };
    });
    mocks.applications.groupBy.mockImplementation(async ({ by, where }) => {
      expect(by).toEqual(["profileId", "ownerId"]);
      expect(where).toMatchObject({
        ownerId: { in: ["member"] },
        profileId: { in: ["east"] },
        submitted: true,
      });
      const day = where.OR[0].submittedAt;
      expect(day).toEqual({ gte: new Date("2026-12-17T05:00:00Z"), lt: new Date("2026-12-18T05:00:00Z") });
      const effectiveTime = row.submittedAt ?? row.appliedAt ?? row.createdAt;
      const isCounted = row.submitted === where.submitted && effectiveTime >= day.gte && effectiveTime < day.lt;
      return isCounted ? [{ profileId: row.profileId, ownerId: row.ownerId, _count: { _all: 1 } }] : [];
    });

    expect(await getMissedDailyBidPlans("member", "MEMBER", now)).toEqual([
      expect.objectContaining({ profileId: "east", date: "2026-12-17", actual: 0 }),
    ]);
    await updateApplicationSubmission({ applicationId: "app", action: "confirm-now" });
    expect(await getMissedDailyBidPlans("member", "MEMBER", now)).toEqual([
      expect.objectContaining({ profileId: "east", actual: 0 }),
    ]);
    await updateApplicationSubmission({ applicationId: "app", action: "undo" });
    await updateApplicationSubmission({ applicationId: "app", action: "confirm-listed" });
    expect(await getMissedDailyBidPlans("member", "MEMBER", now)).toEqual([
      expect.objectContaining({ profileId: "east", memberId: "member", date: "2026-12-17", target: 3, actual: 1 }),
    ]);
  });
});
