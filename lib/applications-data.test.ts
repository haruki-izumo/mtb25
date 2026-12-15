import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findProfiles: vi.fn(),
  findUser: vi.fn(),
  findApplications: vi.fn(),
  countApplications: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    profile: { findMany: mocks.findProfiles },
    user: { findUnique: mocks.findUser },
    application: {
      findMany: mocks.findApplications,
      count: mocks.countApplications,
    },
  },
}));

import { getApplicationsPageData } from "@/lib/applications-data";

const profiles = [
  {
    id: "p1",
    code: "01",
    displayName: "Profile One",
    country: "US",
    dates: [
      "2026-12-01T05:00:00.000Z",
      "2026-12-14T17:00:00.000Z",
      "2026-12-15T04:59:59.999Z",
      "2026-12-15T05:00:00.000Z",
      "2026-12-16T04:59:59.999Z",
      "2026-12-16T05:00:00.000Z",
    ],
  },
  {
    id: "p2",
    code: "02",
    displayName: "Profile Two",
    country: "US",
    dates: ["2026-11-30T20:00:00.000Z"],
  },
  { id: "p3", code: "03", displayName: "Profile Three", country: "US", dates: [] },
];

describe("Applications sidebar date counts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T19:00:00Z"));
    mocks.findUser.mockResolvedValue({ timezone: "America/New_York" });
    mocks.findApplications.mockResolvedValue([]);
    mocks.countApplications.mockResolvedValue(0);
    mocks.findProfiles.mockImplementation(({ select }) => {
      const relation = select._count.select.applications;
      const bounds = relation === true ? undefined : relation.where.createdAt;
      return Promise.resolve(
        profiles.map(({ dates, ...profile }) => ({
          ...profile,
          _count: {
            applications: dates.filter((stamp) => {
              const date = new Date(stamp);
              return (
                (!bounds?.gte || date >= bounds.gte) &&
                (!bounds?.lte || date <= bounds.lte)
              );
            }).length,
          },
        })),
      );
    });
  });

  afterEach(() => vi.useRealTimers());

  it.each([
    { range: "all", counts: [6, 1, 0] },
    { range: "today", counts: [2, 0, 0] },
    { range: "week", counts: [5, 0, 0] },
    { range: "month", counts: [6, 0, 0] },
  ] as const)("returns date-filtered counts for $range", async ({ range, counts }) => {
    const data = await getApplicationsPageData({ userId: "u1", role: "ADMIN", range });
    expect(data.profiles.map((profile) => profile.applicationCount)).toEqual(counts);
  });

  it("uses the same inclusive local-day bounds for counts and list queries", async () => {
    const data = await getApplicationsPageData({
      userId: "u1",
      role: "MEMBER",
      profileId: "p2",
      q: "Example",
      range: "custom",
      from: "2026-12-15",
      to: "2026-12-15",
    });

    const dateFilter = {
      createdAt: {
        gte: new Date("2026-12-15T05:00:00.000Z"),
        lte: new Date("2026-12-16T04:59:59.999Z"),
      },
    };
    expect(mocks.findProfiles.mock.calls[0][0]).toMatchObject({
      where: { assignedMembers: { some: { id: "u1" } } },
      select: { _count: { select: { applications: { where: dateFilter } } } },
    });
    const where = mocks.findApplications.mock.calls[0][0].where;
    expect(where).toMatchObject({ ...dateFilter, profileId: "p2" });
    expect(where.OR).toBeDefined();
    expect(mocks.countApplications).toHaveBeenCalledWith({ where });
    expect(data.profiles.map((profile) => profile.applicationCount)).toEqual([2, 0, 0]);
  });

  it("fetches table fields without loading the generated résumé payload", async () => {
    await getApplicationsPageData({ userId: "u1", role: "ADMIN" });

    const args = mocks.findApplications.mock.calls[0][0];
    expect(args).not.toHaveProperty("include");
    expect(args.select).toMatchObject({
      company: true,
      jobTitle: true,
      createdAt: true,
      appliedAt: true,
      resumePdfUrl: true,
      coverPdfUrl: true,
    });
    expect(args.select).not.toHaveProperty("resultInfo");
    expect(args.select).not.toHaveProperty("keyPreview");
  });

  it("handles a custom range with only an end date", async () => {
    const data = await getApplicationsPageData({
      userId: "u1",
      role: "ADMIN",
      range: "custom",
      to: "2026-12-14",
    });
    expect(data.profiles.map((profile) => profile.applicationCount)).toEqual([3, 1, 0]);
  });
});
