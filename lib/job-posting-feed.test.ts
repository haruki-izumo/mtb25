import { describe, expect, it, vi } from "vitest";
import { fetchJobPostingSource, matchesJobicyMarket, plainJobDescription } from "./job-posting-feed";

const now = new Date("2026-12-22T17:00:00Z");
function row(id: number, jobGeo: string, extra: Record<string, unknown> = {}) {
  return { id, jobGeo, url: `https://jobicy.com/jobs/${id}-test?utm_source=somewhere`, jobTitle: "Engineer",
    companyName: "R &amp; D", jobExcerpt: "<p>Example role</p>", pubDate: "2026-12-20 19:03:00", ...extra };
}

describe("remote job imports", () => {
  it("uses explicit regional eligibility without guessing from APAC or UK-only labels", () => {
    expect(matchesJobicyMarket("UK, Switzerland, Norway", "EU")).toBe(false);
    expect(matchesJobicyMarket("France,  Spain, UK", "EU")).toBe(true);
    expect(matchesJobicyMarket("Europe Only", "EU")).toBe(true);
    expect(matchesJobicyMarket("Spain", "US")).toBe(false);
    expect(matchesJobicyMarket("APAC", "PH")).toBe(false);
    expect(matchesJobicyMarket("Singapore, Philippines", "PH")).toBe(true);
    expect(matchesJobicyMarket("Anywhere in the World", "PH")).toBe(true);
  });

  it("reads each Jobicy page, verifies remote eligibility, and deduplicates IDs", async () => {
    const request = vi.fn<typeof fetch>(async (url) => new URL(String(url)).searchParams.has("cursor")
      ? Response.json({ jobs: [row(3, "Philippines"), row(4, "Anywhere"), row(5, "UK")], nextCursor: null })
      : Response.json({ jobs: [
        row(1, "USA"), row(2, "France"), row(4, "Anywhere"),
        row(6, "Anywhere", { url: "https://jobicy.com.evil.example/jobs/6" }),
        row(7, "USA", { jobDescription: "<p>This role is hybrid in Boston.</p>" }),
        row(8, "Anywhere", { expiryDate: "2026-12-21T12:00:00Z" }),
        row(9, "USA", { remote: false }),
        row(11, "USA", { jobDescription: "<p>Optional travel. No office attendance required.</p>" }),
        row(12, "USA", { jobDescription: "<p>Work model: On-site.</p>" }),
        row(13, "USA", { jobDescription: "<p>Expected to spend two days a week in the office.</p>" }),
      ], nextCursor: "later" }));
    const data = await fetchJobPostingSource("Jobicy", { request, now });
    expect(request).toHaveBeenCalledTimes(2);
    expect(data.jobs.map((job) => job.sourceId).sort()).toEqual(["1", "11", "2", "3", "4"]);
    expect(data.removedIds).toEqual(expect.arrayContaining(["7","8","9","12","13"]));
    expect(data.jobs.find((job) => job.sourceId === "4")).toMatchObject({
      source: "Jobicy", regions: ["US", "EU", "PH"], company: "R & D", description: "Example role",
      publishedAt: new Date("2026-12-20T19:03:00Z"), sourceUrl: "https://jobicy.com/jobs/4-test",
    });
  });

  it("normalizes Himalayas country, pay, timezone, and application links", async () => {
    const base = { title: "Test", companyName: "Acme", locationRestrictions: ["Philippines"],
      timezoneRestrictions: [8], employmentType: "Full Time", minSalary: 10, maxSalary: 20,
      salaryPeriod: "hour", currency: "USD", pubDate: now.getTime() / 1000,
      expiryDate: now.getTime() / 1000 + 300 };
    const link = "https://himalayas.app/companies/acme/jobs/testing";
    const request = vi.fn<typeof fetch>(async () => Response.json({ jobs: [
      { ...base, applicationLink: link + "?utm_source=api", guid: link },
      { ...base, applicationLink: link + "-hybrid", title: "Hybrid test" },
      { ...base, applicationLink: link + "-unverified", locationRestrictions: [] },
      { ...base, applicationLink: link + "-world", locationRestrictions: [], timezoneRestrictions: [] },
    ] }));
    const { jobs } = await fetchJobPostingSource("Himalayas", { request, now });
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      sourceUrl: link + "?utm_source=api", regions: ["PH"], salaryPeriod: "hourly",
      salaryMin: 10, jobTypes: ["Full-Time"], location: "Philippines · Timezone restrictions apply",
    });
    expect(jobs[1].regions).toEqual(["US", "EU", "PH"]);
  });

  it("resumes a Himalayas backfill separately from the fresh window and stops on old pages", async () => {
    const base = { title: "Test", companyName: "Acme", locationRestrictions: ["United States"], timezoneRestrictions: [] };
    const request = vi.fn<typeof fetch>(async (url) => {
      const cursor = new URL(String(url)).searchParams.get("cursor");
      const step = cursor === "saved" ? 9 : +(cursor || 0);
      return Response.json({ jobs: [{ ...base, applicationLink: "https://himalayas.app/companies/acme/jobs/testing-" + step,
        pubDate: now.getTime() / 1000 - (step === 9 ? 8 * 86400 : 1) }], nextCursor: String(step + 1) });
    });
    const data = await fetchJobPostingSource("Himalayas", { request, now, cursor: "saved" });
    expect(request).toHaveBeenCalledTimes(7);
    expect(new URL(String(request.mock.calls[6][0])).searchParams.get("cursor")).toBe("saved");
    expect(data.jobs).toHaveLength(6);
    expect(data.cursor).toBeNull();
  });

  it("uses Remote OK's published-snapshot rows and excludes blank location and hybrid", async () => {
    const row = { id: "123", position: "Engineer", company: "Example", location: "US Only",
      date: now.toISOString(), url: "https://remoteOK.com/remote-jobs/remote-engineer-123",
      salary_min: "30000", salary_max: "40000" };
    const request = vi.fn<typeof fetch>(async () => Response.json([{ legal: "Credit Remote OK" }, row,
      { ...row, id: "124", location: "" }, { ...row, id: "125", position: "Hybrid engineer" }]));
    const { jobs } = await fetchJobPostingSource("Remote OK", { request, now });
    expect(jobs).toMatchObject([{ source: "Remote OK", sourceId: "123", regions: ["US"],
      sourceUrl: "https://remoteok.com/remote-jobs/remote-engineer-123", salaryMin: null }]);
  });

  it("keeps supplied descriptions as plain text with readable headings, paragraphs, and lists", () => {
    const html = '<h2>Responsibilities</h2><p>Build &amp; test&#32;systems.</p><ul><li>Own releases</li><li>Coach peers</li></ul><script>do not render</script>';
    expect(plainJobDescription(html)).toBe("Responsibilities\n\nBuild & test systems.\n\n• Own releases\n• Coach peers");
    expect(plainJobDescription(null)).toBeNull();
    expect(plainJobDescription("<p>" + "x".repeat(41000) + "</p>"))
      .toMatch(/Open the original listing for the rest/);
  });

  it("does not turn a failed source into an empty success, and retains earlier good pages", async () => {
    const request = vi.fn<typeof fetch>(async () => Response.json({}, { status: 429 }));
    await expect(fetchJobPostingSource("Jobicy", { request, now })).rejects.toThrow("HTTP 429");
    request.mockResolvedValueOnce(Response.json({ jobs: [row(4, "Anywhere")], nextCursor: "later" }));
    const result = await fetchJobPostingSource("Jobicy", { request, now });
    expect(result.partial).toBe(true);
    expect(result.jobs).toHaveLength(1);
  });
});
