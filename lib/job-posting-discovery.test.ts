import { describe, expect, it } from "vitest";
import { formatJobSalary, jobDiscoveryConditions, jobDiscoveryParams, jobMetadata, readJobDiscovery } from "./job-posting-discovery";
import { jobPostingsHref } from "./job-posting-rules";

describe("job discovery", () => {
  it("uses only structured and comparable pay and normalizes job type labels", () => {
    const job = jobMetadata({
      jobType: ["Full-time", "Contract", "Full-Time", "Unverified type"], salaryMin: 45.50, salaryMax: 60,
      salaryCurrency: "eur", salaryPeriod: "Hourly",
    });
    expect(job).toMatchObject({ jobTypes: ["Full-Time", "Contract"], salaryAmount: 45.50, salaryCurrency: "EUR", salaryPeriod: "hourly" });
    expect(formatJobSalary(job)).toBe("45.5–60 EUR · hourly");
    expect(jobMetadata({ annualSalaryMax: 100000, annualSalaryCurrency: "USD" }))
      .toMatchObject({ salaryAmount: 100000, salaryMin: null, salaryPeriod: "yearly" });
    expect(jobMetadata({ salaryMin: 25, salaryCurrency: "USD" }).salaryAmount).toBeNull();
    expect(jobMetadata({ salaryMin: 40, salaryMax: 20, salaryCurrency: "USD", salaryPeriod: "hourly" }).salaryAmount).toBeNull();
    expect(formatJobSalary(jobMetadata({ salaryMin: "100000", salaryCurrency: "USD", salaryPeriod: "yearly" }))).toBe("Pay not listed");
  });

  it("retains scoped filters in page links and rejects invalid or duplicate values", () => {
    const parsed = readJobDiscovery({ q: "  Frontend   Shopify   ", kind: "Contract", age: "week", pay: "listed",
      applied: "yes", sort: "salary-high", currency: "php", period: "hourly" }, "saved");
    const path = jobPostingsHref("saved", "PH", 3, jobDiscoveryParams(parsed));
    expect(path).toBe("/job-postings?view=saved&region=PH&page=3&q=Frontend+Shopify&kind=Contract&age=week&applied=yes&pay=listed&sort=salary-high&currency=PHP&period=hourly");
    expect(readJobDiscovery({ q: ["a", "b"], applied: "yes", kind: "unknown", period: "nonsense", sort: "anything" }, "feed"))
      .toMatchObject({ keyword: "", applied: undefined, kind: undefined, sort: "newest", period: "yearly" });
  });

  it("matches all search tokens literally and restricts pay sorting to one cohort", () => {
    const parsed = readJobDiscovery({ q: "Shopify _50%", applied: "no", age: "day", sort: "salary-low", currency: "EUR", period: "monthly" }, "saved");
    const conditions = jobDiscoveryConditions(parsed, new Date("2026-12-21T20:00:00Z"));
    expect(conditions.saved).toMatchObject({
      salaryPeriod: "monthly", salaryCurrency: "EUR", salaryAmount: { not: null }, markedAppliedAt: null,
      createdAt: { gte: new Date("2026-12-20T20:00:00Z") },
    });
    expect(conditions.imported.publishedAt).toEqual({ gte: new Date("2026-12-20T20:00:00Z") });
    expect(conditions.saved.AND?.[1].OR[0]).toEqual({ title: { contains: "\\_50\\%", mode: "insensitive" } });
    expect(conditions.savedOrder[0]).toEqual({ salaryAmount: "asc" });
  });
});
