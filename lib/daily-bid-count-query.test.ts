import { expect, it, vi } from "vitest";
import { getMissedDailyBidPlans } from "./daily-bid-alerts";

const db = vi.hoisted(() => ({
  profile: { findMany: vi.fn() },
  memberDailyBidPlan: { findMany: vi.fn() },
  application: { groupBy: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));

it("counts every application owned by the member on the profile-local date, regardless of confirmation", async () => {
  const start = new Date("2026-11-01T04:00:00Z");
  const end = new Date("2026-11-02T05:00:00Z");
  const day = { gte: start, lt: end };
  db.profile.findMany.mockResolvedValue([{ id: "p1", timezone: "America/New_York" }]);
  db.memberDailyBidPlan.findMany.mockResolvedValue([{
    profileId: "p1", memberId: "m1", target: 5, member: { name: "Member" },
    profile: { code: "P1", displayName: "Example", assignedMembers: [{ id: "m1" }] },
  }]);
  db.application.groupBy.mockResolvedValue([{ profileId: "p1", ownerId: "m1", _count: { _all: 4 } }]);

  const result = await getMissedDailyBidPlans("m1", "MEMBER", new Date("2026-11-02T05:30:00Z"));
  expect(db.application.groupBy).toHaveBeenCalledWith({
    by: ["profileId", "ownerId"],
    where: {
      profileId: { in: ["p1"] },
      ownerId: { in: ["m1"] },
      OR: [{ appliedAt: day }, { appliedAt: null, createdAt: day }],
    },
    _count: { _all: true },
  });
  expect(result).toEqual([expect.objectContaining({ profileId: "p1", memberId: "m1", date: "2026-11-01", target: 5, actual: 4 })]);
});
