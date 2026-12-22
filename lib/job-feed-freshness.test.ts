import { describe, expect, it } from "vitest";
import { jobFeedFreshness } from "./job-feed-freshness";

const now = new Date("2026-12-22T13:00:00Z");
const before = (minutes: number) => new Date(+now - minutes * 60_000);

describe("job feed freshness", () => {
  it("does not label a source that has never been attempted as stale or refreshing", () => {
    expect(jobFeedFreshness(undefined, now)).toEqual({ stale: false, partial: false, refreshing: false, incomplete: false });
  });

  it("separates in-progress and incomplete refreshes from the last successful import", () => {
    const state = { lastSuccessAt: before(120), lastAttemptAt: before(4), lastPartial: true };
    expect(jobFeedFreshness(state, now)).toEqual({ stale: true, partial: true, refreshing: true, incomplete: false });
    expect(jobFeedFreshness({ ...state, lastAttemptAt: before(5) }, now)).toMatchObject({ refreshing: false, incomplete: true });
    expect(jobFeedFreshness({ lastSuccessAt: null, lastAttemptAt: before(30), lastPartial: false }, now))
      .toMatchObject({ stale: false, incomplete: true });
  });

  it("keeps a recently completed partial refresh distinct from a stale one", () => {
    expect(jobFeedFreshness({ lastSuccessAt: before(119), lastAttemptAt: before(119), lastPartial: true }, now))
      .toEqual({ stale: false, partial: true, refreshing: false, incomplete: false });
  });
});
