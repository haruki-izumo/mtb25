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
    dailyBidPlan: { upsert: mocks.upsert },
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
    expect(await saveDailyBidPlan("assigned", 4)).toMatchObject({ ok: true });
    expect(mocks.requireRole).toHaveBeenCalledWith(["ADMIN", "MEMBER"]);
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { id: "assigned", assignedMembers: { some: { id: "manager" } } },
      select: { timezone: true },
    });
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ profileId: "assigned", target: 4 }),
      update: { target: 4 },
    }));
  });

  it("never writes when the profile is outside the member's scope", async () => {
    mocks.findFirst.mockResolvedValue(null);
    expect(await saveDailyBidPlan("unassigned", 4)).toEqual({ ok: false, error: "Profile not found." });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("preserves administrator access without requiring assignment", async () => {
    mocks.requireRole.mockResolvedValue({ user: { id: "admin", role: "ADMIN" } });
    mocks.findFirst.mockResolvedValue({ timezone: "UTC" });
    expect(await saveDailyBidPlan("any-profile", 0)).toMatchObject({ ok: true });
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { id: "any-profile" },
      select: { timezone: true },
    });
  });
});
