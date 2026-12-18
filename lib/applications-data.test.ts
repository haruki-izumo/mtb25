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

import { getApplicationsPageData, parseApplicationDateRange, parseApplicationPage } from "@/lib/applications-data";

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
    mocks.countApplications.mockResolvedValue(1);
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
    { range: "yesterday", counts: [2, 0, 0] },
    { range: "week", counts: [5, 0, 0] },
    { range: "month", counts: [6, 0, 0] },
  ] as const)("returns date-filtered counts for $range", async ({ range, counts }) => {
    const data = await getApplicationsPageData({ userId: "u1", role: "ADMIN", range });
    expect(data.profiles.map((profile) => profile.applicationCount)).toEqual(counts);
  });

  it.each([
    ["near UTC midnight", "2026-12-16T02:00:00Z", "2026-12-14T05:00:00.000Z", "2026-12-15T04:59:59.999Z"],
    ["after a 23-hour day", "2026-03-09T14:00:00Z", "2026-03-08T05:00:00.000Z", "2026-03-09T03:59:59.999Z"],
    ["after a 25-hour day", "2026-11-02T14:00:00Z", "2026-11-01T04:00:00.000Z", "2026-11-02T04:59:59.999Z"],
  ])("filters yesterday %s in the account calendar", async (_label, now, start, end) => {
    vi.setSystemTime(new Date(now));
    const range = parseApplicationDateRange("yesterday");
    expect(range).toBe("yesterday");
    await getApplicationsPageData({ userId: "u1", role: "ADMIN", range });
    const dateFilter = { createdAt: { gte: new Date(start), lte: new Date(end) } };
    expect(mocks.findApplications.mock.calls[0][0].where).toMatchObject(dateFilter);
    expect(mocks.findProfiles.mock.calls[0][0].select._count.select.applications.where).toMatchObject(dateFilter);
    expect(mocks.countApplications).toHaveBeenCalledWith({ where: dateFilter });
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

  it("reuses the verified session timezone without another User query", async () => {
    const data = await getApplicationsPageData({
      userId: "u1",
      role: "ADMIN",
      timeZone: "America/Los_Angeles",
      range: "custom",
      from: "2026-12-15",
      to: "2026-12-15",
    });
    expect(mocks.findUser).not.toHaveBeenCalled();
    expect(data.timeZone).toBe("America/Los_Angeles");
    expect(mocks.countApplications).toHaveBeenCalledWith({
      where: {
        createdAt: {
          gte: new Date("2026-12-15T08:00:00.000Z"),
          lte: new Date("2026-12-16T07:59:59.999Z"),
        },
      },
    });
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

  it.each([undefined, "", "-2", "0", "1.5", "1e2", "9007199254740992"])(
    "rejects an invalid page number (%s)",
    (input) => expect(parseApplicationPage(input)).toBe(1),
  );

  it("paginates the filtered list with a stable tie breaker and unchanged sidebar counts", async () => {
    mocks.countApplications.mockResolvedValue(601);
    const data = await getApplicationsPageData({
      userId: "u1",
      role: "MEMBER",
      profileId: "p2",
      q: "Example",
      range: "today",
      page: parseApplicationPage("12"),
    });
    expect(data).toMatchObject({ page: 12, pageCount: 13, totalCount: 601 });
    expect(mocks.findApplications).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 550,
        take: 50,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        where: expect.objectContaining({ profileId: "p2", createdAt: expect.any(Object), OR: expect.any(Array) }),
      }),
    );
    expect(data.profiles.map((profile) => profile.applicationCount)).toEqual([2, 0, 0]);
  });

  it("clamps an out-of-range direct URL to the last available page", async () => {
    mocks.countApplications.mockResolvedValue(51);
    const data = await getApplicationsPageData({ userId: "u1", role: "ADMIN", page: 10000 });
    expect(data).toMatchObject({ page: 2, pageCount: 2 });
    expect(mocks.findApplications).toHaveBeenCalledWith(expect.objectContaining({ skip: 50, take: 50 }));
  });

  it("skips the list query when no applications match", async () => {
    mocks.countApplications.mockResolvedValue(0);
    const data = await getApplicationsPageData({ userId: "u1", role: "ADMIN", page: 2 });
    expect(data).toMatchObject({ page: 1, pageCount: 1, firstRow: 0, applications: [] });
    expect(mocks.findApplications).not.toHaveBeenCalled();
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
