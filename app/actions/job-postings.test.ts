import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireSession, create, createMany, transaction, updateMany, deleteMany, findUnique, revalidatePath } = vi.hoisted(() => ({
  requireSession: vi.fn(),
  create: vi.fn(),
  createMany: vi.fn(),
  transaction: vi.fn(),
  updateMany: vi.fn(),
  deleteMany: vi.fn(),
  findUnique: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("@/lib/auth-helpers", () => ({ requireSession }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: transaction,
    savedJobPosting: { create, createMany, updateMany, deleteMany },
    importedJobPosting: { findUnique },
  },
}));
vi.mock("next/cache", () => ({ revalidatePath }));

import { markImportedJobApplied, removeSavedJobPosting, saveImportedJobPosting, saveJobPosting, setSavedJobApplied } from "@/app/actions/job-postings";

function form() {
  const values = new FormData();
  values.set("title", "Developer");
  values.set("company", "Example Co");
  values.set("sourceUrl", "https://example.test/jobs/123?utm_source=email");
  values.append("regions", "PH");
  values.append("regions", "US");
  // This is untrusted; the viewer's session, not form input, defines ownership.
  values.set("ownerId", "somebody-else");
  return values;
}

beforeEach(() => {
  vi.resetAllMocks();
  requireSession.mockResolvedValue({ user: { id: "viewer", role: "ADMIN" } });
});

describe("job posting actions", () => {
  it("saves a normalized, private posting which does not count as an application", async () => {
    await expect(saveJobPosting(null, {}, form())).resolves.toHaveProperty("notice");
    expect(create).toHaveBeenCalledWith({ data: {
      ownerId: "viewer", title: "Developer", company: "Example Co", sourceUrl: "https://example.test/jobs/123",
      location: "", description: "", regions: ["US", "PH"],
    } });
    expect(revalidatePath).toHaveBeenCalledWith("/job-postings");
  });

  it("treats a per-owner duplicate as a normal form error", async () => {
    create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("already exists", { code: "P2002", clientVersion: "6" }));
    await expect(saveJobPosting(null, {}, form())).resolves.toEqual({ error: "You already saved a posting with this link." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("keeps Applied when editing details or removing URL tracking parameters", async () => {
    const values = form();
    values.set("title", "Senior Developer");
    values.set("sourceUrl", "https://EXAMPLE.test:443/jobs/123?utm_campaign=new");
    updateMany.mockResolvedValueOnce({ count: 1 });
    await expect(saveJobPosting("ownjob", {}, values)).resolves.toHaveProperty("notice");
    expect(updateMany).toHaveBeenCalledOnce();
    expect(updateMany).toHaveBeenCalledWith({
      where: { ownerId: "viewer", id: "ownjob", sourceUrl: "https://example.test/jobs/123" },
      data: expect.objectContaining({ title: "Senior Developer" }),
    });
    expect(updateMany.mock.calls[0][0].data).not.toHaveProperty("markedAppliedAt");
  });

  it("clears Applied in the same update when replacing the job URL", async () => {
    const values = form();
    values.set("sourceUrl", "https://example.test/jobs/456?utm_source=email");
    const sourceUrl = "https://example.test/jobs/456";
    updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    await expect(saveJobPosting("ownjob", {}, values)).resolves.toHaveProperty("notice");
    expect(updateMany).toHaveBeenCalledTimes(2);
    expect(updateMany).toHaveBeenNthCalledWith(2, {
      where: { ownerId: "viewer", id: "ownjob", sourceUrl: { not: sourceUrl } },
      data: expect.objectContaining({ sourceUrl, markedAppliedAt: null, fullDescription: null }),
    });
  });

  it("scopes edits and deletes to the signed-in owner, including for admins", async () => {
    updateMany.mockResolvedValue({ count: 0 });
    deleteMany.mockResolvedValue({ count: 0 });
    await expect(saveJobPosting("anotherposting", {}, form())).resolves.toHaveProperty("error");
    await expect(removeSavedJobPosting("anotherposting")).resolves.toHaveProperty("error");
    expect(updateMany).toHaveBeenCalledTimes(2);
    for (const [args] of updateMany.mock.calls) {
      expect(args.where).toMatchObject({ ownerId: "viewer", id: "anotherposting" });
    }
    expect(updateMany.mock.calls[1][0].data).toMatchObject({ jobTypes: [], salaryAmount: null });
    expect(deleteMany).toHaveBeenCalledWith({ where: { ownerId: "viewer", id: "anotherposting" } });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("copies imported listings using server-trusted data into only the viewer's saved jobs", async () => {
    const source = { title: "Designer", company: "Example Co", sourceUrl: "https://jobicy.com/jobs/123",
      location: "Europe", description: "Design a website", regions: ["EU"] };
    findUnique.mockResolvedValue(source);
    await expect(saveImportedJobPosting("importedjob")).resolves.toHaveProperty("notice");
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "importedjob", remoteVerified: true }) }));
    expect(create).toHaveBeenCalledWith({ data: { ...source, ownerId: "viewer" } });
  });

  it("marks an imported job without overwriting an existing copy or applied time", async () => {
    const source = { title: "Designer", company: "Example Co", sourceUrl: "https://jobicy.com/jobs/123",
      location: "Europe", description: "", regions: ["EU"] };
    findUnique.mockResolvedValue(source);
    await expect(markImportedJobApplied("importedjob")).resolves.toHaveProperty("notice");
    expect(createMany).toHaveBeenCalledWith({
      skipDuplicates: true, data: { ...source, ownerId: "viewer", markedAppliedAt: expect.any(Date) },
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { ownerId: "viewer", sourceUrl: source.sourceUrl, markedAppliedAt: null },
      data: { markedAppliedAt: expect.any(Date) },
    });
    expect(transaction).toHaveBeenCalledOnce();
    expect(revalidatePath).toHaveBeenCalledWith("/job-postings");
  });

  it("scopes Applied and Undo to the owner, even for an admin", async () => {
    updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    await expect(setSavedJobApplied("somebodyelsesjob", true)).resolves.toHaveProperty("error");
    expect(revalidatePath).not.toHaveBeenCalled();
    await expect(setSavedJobApplied("ownjob", false)).resolves.toHaveProperty("notice");
    expect(updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: "somebodyelsesjob", ownerId: "viewer" }, data: { markedAppliedAt: expect.any(Date) },
    });
    expect(updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: "ownjob", ownerId: "viewer" }, data: { markedAppliedAt: null },
    });
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it("does not read or write postings without a valid session", async () => {
    requireSession.mockRejectedValue(new Error("not signed in"));
    await expect(saveJobPosting(null, {}, form())).rejects.toThrow("not signed in");
    await expect(saveImportedJobPosting("importedjob")).rejects.toThrow("not signed in");
    await expect(removeSavedJobPosting("savedjob")).rejects.toThrow("not signed in");
    await expect(markImportedJobApplied("importedjob")).rejects.toThrow("not signed in");
    await expect(setSavedJobApplied("savedjob", true)).rejects.toThrow("not signed in");
    expect(updateMany).not.toHaveBeenCalled();
    expect(createMany).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });
});
