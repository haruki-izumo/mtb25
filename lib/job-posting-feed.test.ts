import { describe, expect, it, vi } from "vitest";
import { fetchJobPostingFeed, matchesJobicyMarket, plainJobDescription } from "./job-posting-feed";

function row(id: number, jobGeo: string) {
  return { id, jobGeo, url: `https://jobicy.com/jobs/${id}-test?utm_source=somewhere`, jobTitle: "Engineer",
    companyName: "R &amp; D", jobExcerpt: "<p>Example role</p>", pubDate: "2026-12-01 19:03:00" };
}

describe("Jobicy import", () => {
  it("uses EU market tags without classifying UK, Switzerland, and Norway as EU", () => {
    expect(matchesJobicyMarket("UK, Switzerland, Norway", "EU")).toBe(false);
    expect(matchesJobicyMarket("France,  Spain, UK", "EU")).toBe(true);
    expect(matchesJobicyMarket("Europe", "EU")).toBe(true);
    expect(matchesJobicyMarket("Spain", "US")).toBe(false);
    expect(matchesJobicyMarket("Singapore", "PH")).toBe(false);
  });

  it("credits source, sanitizes fields, and consolidates overlapping market matches", async () => {
    const request = vi.fn<typeof fetch>(async (url) => {
      const geo = new URL(String(url)).searchParams.get("geo");
      const specific = geo === "usa" ? row(1, "USA") : geo === "europe" ? row(2, "France") : row(3, "Philippines");
      return Response.json({ success: true, jobs: [
        specific, row(4, "Anywhere"), row(5, "UK"),
        { ...row(6, "Anywhere"), url: "https://jobicy.com.evil.example/jobs/6" },
      ] });
    });
    const data = await fetchJobPostingFeed(request, async () => {});
    expect(request).toHaveBeenCalledTimes(3);
    expect(data.map((job) => job.sourceId).sort()).toEqual(["1", "2", "3", "4"]);
    expect(data.find((job) => job.sourceId === "4")).toMatchObject({
      source: "Jobicy", regions: ["US", "EU", "PH"], company: "R & D", description: "Example role",
      publishedAt: new Date("2026-12-01T19:03:00Z"), sourceUrl: "https://jobicy.com/jobs/4-test",
    });
  });

  it("keeps supplied descriptions as plain text with readable headings, paragraphs, and lists", () => {
    const html = '<h2>Responsibilities</h2><p>Build &amp; test&#32;systems.</p><ul><li>Own releases</li><li>Coach peers</li></ul><script>do not render</script>';
    expect(plainJobDescription(html)).toBe("Responsibilities\n\nBuild & test systems.\n\n• Own releases\n• Coach peers");
    expect(plainJobDescription(null)).toBeNull();
    expect(plainJobDescription("<p>" + "x".repeat(41000) + "</p>"))
      .toMatch(/Open the original listing for the rest/);
  });

  it("does not turn a failed source refresh into an apparently empty successful refresh", async () => {
    const request = vi.fn<typeof fetch>(async () => Response.json({}, { status: 429 }));
    await expect(fetchJobPostingFeed(request, async () => {})).rejects.toThrow("HTTP 429");
  });
});
