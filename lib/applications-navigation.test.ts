import { describe, expect, it } from "vitest";
import { applicationsHref } from "./applications-navigation";

describe("Applications navigation", () => {
  const filters = "range=custom&from=2026-12-01&to=2026-12-15&profileId=p1&q=Shopify";
  it("preserves every filter when paging", () => {
    expect(applicationsHref(filters, { page: "3" }, true)).toBe(`/applications?${filters}&page=3`);
    expect(applicationsHref(`${filters}&page=2`, { page: null }, true)).toBe(`/applications?${filters}`);
  });
  it("resets the page when changing search, date, or profile", () => {
    const changesToTest: Record<string, string | null>[] = [
      { q: "React" },
      { range: "today", from: null, to: null },
      { profileId: "p2" },
    ];
    for (const changes of changesToTest) {
      expect(applicationsHref(`${filters}&page=3`, changes)).not.toContain("page=");
    }
    expect(applicationsHref("profileId=p1&page=3", { profileId: null })).toBe("/applications");
  });
});
