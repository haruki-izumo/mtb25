import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  findFirst: vi.fn(),
  upsert: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/auth-helpers", () => ({ requireRole: mocks.requireRole }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    profile: { findFirst: mocks.findFirst },
    memberDailyBidPlan: { upsert: mocks.upsert },
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { saveDailyBidPlan } from "./daily-bid-plan";

describe("daily bid plan permissions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireRole.mockResolvedValue({ user: { id: "manager", role: "MEMBER" } });
  });

  it("uses the current profile assignment to authorize member edits", async () => {
    mocks.findFirst.mockResolvedValue({ timezone: "UTC" });
    expect(await saveDailyBidPlan("assigned", "manager", 4)).toMatchObject({ ok: true });
    expect(mocks.requireRole).toHaveBeenCalledWith(["ADMIN", "MEMBER"]);
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { id: "assigned", assignedMembers: { some: { id: "manager", role: { in: ["ADMIN", "MEMBER"] } } } },
      select: { timezone: true },
    });
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ profileId: "assigned", memberId: "manager", target: 4 }),
      update: { target: 4 },
    }));
  });

  it("never writes when the profile is outside the member's scope", async () => {
    mocks.findFirst.mockResolvedValue(null);
    expect(await saveDailyBidPlan("unassigned", "manager", 4)).toEqual({ ok: false, error: "Member is not assigned to this profile." });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("rejects a member attempting to edit a coworker's target", async () => {
    expect(await saveDailyBidPlan("assigned", "coworker", 4)).toMatchObject({ ok: false });
    expect(mocks.findFirst).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("lets administrators edit a currently assigned member’s target", async () => {
    mocks.requireRole.mockResolvedValue({ user: { id: "admin", role: "ADMIN" } });
    mocks.findFirst.mockResolvedValue({ timezone: "UTC" });
    expect(await saveDailyBidPlan("any-profile", "manager", 0)).toMatchObject({ ok: true });
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { id: "any-profile", assignedMembers: { some: { id: "manager", role: { in: ["ADMIN", "MEMBER"] } } } },
      select: { timezone: true },
    });
  });
});
