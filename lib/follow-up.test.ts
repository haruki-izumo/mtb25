import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { followUpHref, parseFollowUpDate, parseFollowUpPage, parseFollowUpTab } from "./follow-up-rules";

describe("follow-up queue input", () => {
  it("accepts real calendar dates and rejects normalization or ambiguous timestamps", () => {
    expect(parseFollowUpDate("2028-02-29")?.toISOString()).toBe("2028-02-29T00:00:00.000Z");
    for (const date of ["2026-02-29", "2026-04-31", "2026-12-9", "2026-12-09T00:00:00Z", "1900-02-29"]) {
      expect(parseFollowUpDate(date)).toBeNull();
    }
  });

  it("bounds page offsets and produces independent missing queue pagination", () => {
    expect(parseFollowUpTab("bogus")).toBe("due");
    expect(parseFollowUpTab("missing")).toBe("missing");
    expect(parseFollowUpPage("5001")).toBe(1);
    expect(parseFollowUpPage("5e3")).toBe(1);
    expect(parseFollowUpPage("3")).toBe(3);
    expect(followUpHref("missing", 2, 4)).toBe("/follow-ups?tab=missing&page=2&interviewPage=4");
  });
});

const url = process.env.FOLLOW_UP_TEST_DATABASE_URL;
if (url) {
  const dbUrl = new URL(url);
  if (!["127.0.0.1", "localhost"].includes(dbUrl.hostname) || dbUrl.pathname !== "/follow_up_test" || dbUrl.search) {
    throw new Error("Follow-up tests require disposable local follow_up_test.");
  }
}

const auth = vi.hoisted(() => ({ user: { id: "", role: "MEMBER" as "MEMBER" | "INTERVIEWER" } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ requireSession: async () => auth }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: url ?? "postgresql://test:test@127.0.0.1:1/unused" }) };
});

describe.skipIf(!url)("follow-up queue data and actions on PostgreSQL", () => {
  let db: PrismaClient;
  const ids = ["member", "teammate", "outsider", "interviewer", "profile-a", "profile-b", "due", "tomorrow", "missing", "closed", "outside",
    "interview", "undated", "outside-interview", "canceled"].map((id) => "fu-" + id);
  const [member, teammate, outsider, interviewer, first, second, due, tomorrow, missing, closed, outside,
    upcoming, undated, outsideInterview, canceled] = ids;
  const now = new Date("2026-12-18T02:05:00Z");
  const user = { id: member, role: "MEMBER" as const, timezone: "America/New_York" };
  const names = [first, second];
  const people = [member, teammate, outsider, interviewer];
  const profileData = (id: string) => ({
    id, code: id, displayName: "Synthetic profile", fullName: "Synthetic profile",
    email: id + "@example.test", country: "US", timezone: "America/New_York",
  });

  beforeAll(async () => {
    db = (await import("@/lib/prisma")).prisma;
    await db.user.createMany({ data: people.map((id) => ({
      id, name: id, email: id + "@example.test", passwordHash: "fixture-not-for-login",
      role: id === interviewer ? "INTERVIEWER" : "MEMBER",
    })) });
    await db.profile.create({ data: {
      ...profileData(first), interviewerId: interviewer,
      assignedMembers: { connect: [{ id: member }, { id: teammate }] },
    } });
    await db.profile.create({ data: { ...profileData(second), assignedMembers: { connect: { id: outsider } } } });
    await db.application.createMany({ data: [
      { id: due, profileId: first, followUpDueOn: parseFollowUpDate("2026-12-17"), followUpOwnerId: teammate, followUpNote: "Synthetic next step" },
      { id: tomorrow, profileId: first, followUpDueOn: parseFollowUpDate("2026-12-18"), followUpOwnerId: teammate },
      { id: missing, profileId: first },
      { id: closed, profileId: first, status: "REJECTED" as const },
      { id: outside, profileId: second, followUpDueOn: parseFollowUpDate("2026-12-17") },
    ].map((row) => ({ ...row, ownerId: row.id === missing ? null : member, company: row.id, jobTitle: "Engineer" })) });
    await db.interviewProcess.createMany({ data: [
      { id: upcoming, profileId: first, status: "FIRST_STEP" as const },
      { id: undated, profileId: first, status: "NEXT_STEP" as const },
      { id: canceled, profileId: first, status: "RESCHEDULE" as const },
      { id: outsideInterview, profileId: second, status: "FIRST_STEP" as const },
    ].map((row) => ({ ...row, ownerMemberId: member, companyName: row.id, jobTitle: "Engineer" })) });
    await db.round.createMany({ data: [upcoming, canceled, outsideInterview].map((id) => ({
      processId: id, type: "TECH", roundNumber: 1, startAt: new Date("2026-12-20T14:00:00Z"),
      endAt: new Date("2026-12-20T14:30:00Z"), interviewerName: "Synthetic interviewer", bookedById: member,
      outcome: id === canceled ? "CANCELED" : "PENDING",
    })) });
  });

  afterAll(async () => {
    if (!db) return;
    try {
      await db.profile.deleteMany({ where: { id: { in: names } } });
      await db.user.deleteMany({ where: { id: { in: people } } });
    } finally { await db.$disconnect(); }
  });

  it("uses the account date, selects booked rounds, and scopes both kinds of records", async () => {
    const { getFollowUpQueue } = await import("./follow-up-data");
    const result = await getFollowUpQueue({ user, tab: "due", now });
    expect(result.todayKey).toBe("2026-12-17");
    expect(result.applications.items.map((row) => row.id)).toEqual([due]);
    expect(result.applications.items[0].followUpOwner?.id).toBe(teammate);
    expect(result.applications.items[0].owner?.id).toBe(member);
    expect((await getFollowUpQueue({ user, tab: "scheduled", now })).applications.items.map((row) => row.id)).toEqual([tomorrow]);
    const absent = await getFollowUpQueue({ user, tab: "missing", now });
    expect(absent.applications.items.map((row) => row.id)).toEqual([missing]);
    expect(absent.applications.items[0].owner).toBeNull();
    expect(absent.missingInterviews.items.map((row) => row.id).sort()).toEqual([canceled, undated].sort());
    expect((await getFollowUpQueue({ user, tab: "interviews", now })).rounds.items.map((row) => row.process.id)).toEqual([upcoming]);
    const readonly = await getFollowUpQueue({ user: { ...user, id: interviewer, role: "INTERVIEWER" }, tab: "due", now });
    expect(readonly.applications.items.map((row) => row.id)).toEqual([due]);
    expect(readonly.applications.items[0].eligibleOwners).toEqual([]);
  });

  it("rejects unauthorized writes and keeps the original application owner unchanged", async () => {
    const { saveApplicationFollowUp } = await import("@/app/actions/follow-ups");
    const form = async (id: string, ownerId: string, dueOn = "2026-12-18", operation = "save") => {
      const { updatedAt } = await db.application.findUniqueOrThrow({ where: { id }, select: { updatedAt: true } });
      const data = new FormData();
      for (const [key, value] of Object.entries({ applicationId: id, operation, dueOn, ownerId, note: "Contact recruiter", revision: updatedAt.toISOString() })) data.set(key, value);
      return data;
    };
    auth.user = { id: interviewer, role: "INTERVIEWER" };
    expect((await saveApplicationFollowUp({}, await form(due, teammate))).error).toMatch(/not edit/);
    auth.user = { id: member, role: "MEMBER" };
    expect((await saveApplicationFollowUp({}, await form(outside, outsider))).error).toMatch(/no longer available/);
    expect((await saveApplicationFollowUp({}, await form(due, outsider))).error).toMatch(/no longer available/);
    expect((await saveApplicationFollowUp({}, await form(due, teammate, "2026-02-30"))).error).toMatch(/real calendar/);
    expect(await saveApplicationFollowUp({}, await form(due, teammate))).toEqual({ saved: true });
    expect(await db.application.findUnique({ where: { id: due }, select: { ownerId: true, followUpOwnerId: true } }))
      .toEqual({ ownerId: member, followUpOwnerId: teammate });
    expect(await saveApplicationFollowUp({}, await form(missing, teammate))).toEqual({ saved: true });
    expect(await saveApplicationFollowUp({}, await form(missing, teammate, "", "clear"))).toEqual({ saved: true });
    expect(await db.application.findUnique({ where: { id: missing }, select: {
      ownerId: true, followUpOwnerId: true, followUpDueOn: true, followUpNote: true,
    } })).toEqual({ ownerId: null, followUpOwnerId: null, followUpDueOn: null, followUpNote: null });
    await db.profile.update({ where: { id: first }, data: { assignedMembers: { disconnect: { id: teammate } } } });
    const { getFollowUpQueue } = await import("./follow-up-data");
    const scheduled = await getFollowUpQueue({ user, tab: "scheduled", now });
    expect(scheduled.applications.items.find((row) => row.id === due)?.followUpOwner).toBeNull();
  });

  it("allows only one parallel save and refuses to complete a newer follow-up from a stale tab", async () => {
    const { getFollowUpQueue } = await import("./follow-up-data");
    const { saveApplicationFollowUp } = await import("@/app/actions/follow-ups");
    auth.user = { id: member, role: "MEMBER" };
    const read = async () => (await getFollowUpQueue({ user, tab: "scheduled", now }))
      .applications.items.find((row) => row.id === tomorrow)!;
    const before = await read();
    const submit = (revision: string, note: string, operation = "save") => {
      const data = new FormData();
      for (const [key, value] of Object.entries({
        applicationId: tomorrow, operation, dueOn: "2026-12-18", ownerId: member, note, revision,
      })) data.set(key, value);
      return saveApplicationFollowUp({}, data);
    };

    const revision = before.updatedAt.toISOString();
    const saves = await Promise.all([submit(revision, "First editor"), submit(revision, "Second editor")]);
    expect(saves.filter((result) => result.saved)).toHaveLength(1);
    expect(saves.filter((result) => result.refreshNeeded)).toHaveLength(1);
    expect(await submit(revision, "", "clear")).toHaveProperty("refreshNeeded", true);
    expect(await submit("", "Old tab without a revision")).toHaveProperty("refreshNeeded", true);
    const latest = await read();
    expect(latest.followUpNote).toBe(saves[0].saved ? "First editor" : "Second editor");
    expect(latest.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(await submit(latest.updatedAt.toISOString(), "", "clear")).toEqual({ saved: true });
    expect((await db.application.findUniqueOrThrow({ where: { id: tomorrow } })).followUpNote).toBeNull();
  });

});
