import { describe, expect, it } from "vitest";
import { getJobPostingPagination, jobPostingsHref, normalizeJobPostingUrl, parseJobPostingForm, parseJobPostingMarket, parseJobPostingPage } from "@/lib/job-posting-rules";

describe("saved job posting inputs", () => {
  it("uses a canonical HTTP(S) link and retains arbitrary job IDs and SPA anchors", () => {
    expect(normalizeJobPostingUrl(" HTTPS://Careers.EXAMPLE:443/jobs?req=12&utm_source=mail&fbclid=1#/apply "))
      .toBe("https://careers.example/jobs?req=12#/apply");
    expect(normalizeJobPostingUrl("https://example.test/jobs?req=13")).not.toBe(normalizeJobPostingUrl("https://example.test/jobs?req=12"));
  });

  it.each(["javascript:alert(1)", "data:text/html,test", "file:///tmp/foo", "//example.test/jobs",
    "https://owner:password@example.test/", "http://example.test/we\nb", "https://example.test/" + "x".repeat(1800)])
    ("rejects unsafe or overly long source links (%s)", (input) => expect(normalizeJobPostingUrl(input)).toBeNull());

  it("requires a region, preserves plain-text description, and deduplicates selected regions", () => {
    const form = new FormData();
    form.set("title", " UI developer ");
    form.set("company", "Example Co");
    form.set("sourceUrl", "https://example.test/jobs/123");
    form.set("description", "A literal <img>\nline two");
    expect(parseJobPostingForm(form)).toHaveProperty("error");
    form.append("regions", "EU");
    form.append("regions", "PH");
    form.append("regions", "PH");
    expect(parseJobPostingForm(form)).toEqual({ data: {
      title: "UI developer", company: "Example Co", location: "", sourceUrl: "https://example.test/jobs/123",
      description: "A literal <img>\nline two", regions: ["EU", "PH"],
    } });
    form.append("regions", "UK");
    expect(parseJobPostingForm(form)).toHaveProperty("error");
  });

  it("keeps pagination and filters explicit and bounded", () => {
    expect(jobPostingsHref("saved", "PH", 2)).toBe("/job-postings?view=saved&region=PH&page=2");
    expect(jobPostingsHref("feed")).toBe("/job-postings");
    expect(parseJobPostingMarket(["US", "EU"])).toBeUndefined();
    expect(parseJobPostingPage("9007199254740992")).toBe(1);
    expect(parseJobPostingPage(["2", "3"])).toBe(1);
    expect(parseJobPostingPage("02")).toBe(1);
    expect(parseJobPostingPage("2")).toBe(2);
  });

  it("calculates exact page counts and clamps stale or out-of-range requests before fetching rows", () => {
    expect(getJobPostingPagination(0, 7)).toEqual({ page: 1, totalPages: 0, skip: 0 });
    expect(getJobPostingPagination(20, 2)).toEqual({ page: 1, totalPages: 1, skip: 0 });
    expect(getJobPostingPagination(40, 2)).toEqual({ page: 2, totalPages: 2, skip: 20 });
    expect(getJobPostingPagination(41, parseJobPostingPage("99999"))).toEqual({ page: 3, totalPages: 3, skip: 40 });
  });
});
