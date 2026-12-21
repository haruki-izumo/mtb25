import { describe, expect, it } from "vitest";
import { interviewRangeBounds, parseInterviewWallTime, validCalendarDateKey } from "@/lib/interview-time";
import { getBookableSlotsForViewerDay } from "@/lib/availability";

const eastern = "America/New_York";
describe("interview date filters", () => {
  it("uses the account date for Today and Custom past midnight UTC", () => {
    const now = new Date("2026-12-22T01:00:00Z");
    const expected = {
      gte: new Date("2026-12-21T05:00:00.000Z"), lte: new Date("2026-12-22T04:59:59.999Z"),
    };
    expect(interviewRangeBounds({ range: "today" }, eastern, now)).toEqual(expected);
    expect(interviewRangeBounds({ range: "custom", from: "2026-12-21", to: "2026-12-21" }, eastern)).toEqual(expected);
  });

  it.each([["2026-03-08", 23], ["2026-11-01", 25]])("uses the true length of the DST day %s", (key, hours) => {
    const { gte, lte } = interviewRangeBounds({ range: "custom", from: key, to: key }, eastern);
    expect((lte!.getTime() + 1 - gte!.getTime()) / 3_600_000).toBe(hours);
  });

  it("handles invalid dates and uses account clock time across DST for rolling ranges", () => {
    expect(validCalendarDateKey("2026-02-29")).toBe(false);
    expect(interviewRangeBounds({ range: "custom", from: "2026-04-31" }, eastern).gte).toBeUndefined();
    expect(interviewRangeBounds({ range: "7d" }, eastern, new Date("2026-03-10T13:00:00Z")).gte)
      .toEqual(new Date("2026-03-03T14:00:00Z"));
    expect(interviewRangeBounds({ range: "1y" }, eastern, new Date("2024-02-29T14:00:00Z")).gte)
      .toEqual(new Date("2023-02-28T14:00:00Z"));
  });
});

describe("manual interview start", () => {
  it("converts the account wall clock to the right UTC instant", () => {
    expect(parseInterviewWallTime("2026-12-21T09:00", eastern)).toEqual({ ok: true, startAt: "2026-12-21T14:00:00.000Z" });
    expect(parseInterviewWallTime("2026-03-08T02:30", "UTC")).toEqual({ ok: true, startAt: "2026-03-08T02:30:00.000Z" });
    expect(parseInterviewWallTime("2026-07-21T09:00", eastern)).toEqual({ ok: true, startAt: "2026-07-21T13:00:00.000Z" });
  });

  it("rejects nonexistent and ambiguous transitions instead of silently shifting appointments", () => {
    expect(parseInterviewWallTime("2026-03-08T02:30", eastern)).toMatchObject({ ok: false, error: expect.stringContaining("does not exist") });
    expect(parseInterviewWallTime("2026-11-01T01:30", eastern)).toMatchObject({ ok: false, error: expect.stringContaining("occurs twice") });
    expect(parseInterviewWallTime("2026-12-99T09:00", eastern)).toMatchObject({ ok: false });
  });
});

describe("New interview slot date", () => {
  it("includes adjacent profile dates in the account's day without moving profile rules or re-anchoring slots", () => {
    const slots = getBookableSlotsForViewerDay({
      dateKey: "2026-12-21", viewerTimeZone: eastern, profileTimeZone: "UTC", durationMinutes: 30,
      rules: [
        { weekday: 1, startMinute: 4 * 60, endMinute: 4 * 60 + 30 }, // Sunday Eastern, excluded
        { weekday: 2, startMinute: 60, endMinute: 90 }, // Monday 8 PM Eastern
      ],
      overrides: [], busy: [],
    });
    expect(slots.map((slot) => slot.toISOString())).toEqual(["2026-12-22T01:00:00.000Z"]);
  });
});
