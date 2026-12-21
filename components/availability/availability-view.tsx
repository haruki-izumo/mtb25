"use client";

import { useMemo, useState, useTransition } from "react";
import { format, parseISO } from "date-fns";
import {
  addDaysToKey,
  localDayEndUtc,
  localMinutesToUtc,
  utcRangeToLocalSegments,
  type BookedMeeting,
} from "@/lib/availability";
import { ChevronLeft, ChevronRight, Copy, Pencil, Trash2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  createAvailabilityRule,
  deleteAvailabilityRule,
  updateAvailabilityRule,
  addOpenOverride,
  addBlockOverride,
} from "@/app/actions/availability";
import {
  addInterviewerOpenOverride,
  addInterviewerBlockOverride,
  createInterviewerAvailabilityRule,
  deleteInterviewerAvailabilityRule,
  updateInterviewerAvailabilityRule,
} from "@/app/actions/interviewer-availability";
import { BookingDialog } from "@/components/booking/booking-dialog";
import {
  PHONE_CALL_DIRECTION_LABELS,
  ROUND_OUTCOME_CONFIG,
  ROUND_TYPE_CONFIG,
} from "@/lib/rounds";
import { clockInZone, timeInZone } from "@/lib/interview-time";
import { countryFlag, formatTimezoneLabel } from "@/lib/timezone";
import { cn } from "@/lib/utils";

type Iso = { startAt: string; endAt: string };

/** A column in the grid: a calendar day in the viewer's timezone. */
type DayColumn = { dateKey: string; weekday: number };

type Grid = { open: Iso[]; blocked: Iso[]; booked: BookedMeeting[] };

/** The slice of one hour cell a meeting occupies, as percentages of the cell. */
type MeetingSegment = {
  meeting: BookedMeeting;
  topPct: number;
  heightPct: number;
};

type MeetingHover = {
  key: string;
  meetings: BookedMeeting[];
  top: number;
  left: number;
};

const TOOLTIP_WIDTH = 288;
const TOOLTIP_GAP = 8;

function tooltipPosition(rect: DOMRect, meetingCount: number) {
  const height = 36 + meetingCount * 96;
  let left = rect.right + TOOLTIP_GAP;
  if (left + TOOLTIP_WIDTH > window.innerWidth - TOOLTIP_GAP) {
    left = rect.left - TOOLTIP_WIDTH - TOOLTIP_GAP;
  }
  if (left < TOOLTIP_GAP) left = TOOLTIP_GAP;
  let top = rect.top;
  if (top + height > window.innerHeight - TOOLTIP_GAP) {
    top = Math.max(TOOLTIP_GAP, window.innerHeight - height - TOOLTIP_GAP);
  }
  return { top, left };
}

type CellState = "open" | "blocked" | "booked" | "empty";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type RuleRow = {
  id: string;
  weekday: number;
  startMinute: number;
  endMinute: number;
};

export function AvailabilityView({
  mode = "profile",
  profiles,
  profile,
  interviewer,
  viewerTimeZone,
  weekStartKey,
  days,
  grid,
  textSummary,
  isAdmin = false,
  readOnly = false,
  allowBooking = true,
}: {
  mode?: "profile" | "interviewer";
  profiles: {
    id: string;
    code: string;
    displayName: string;
    country: string;
    timezone: string;
  }[];
  profile: {
    id: string;
    code: string;
    displayName: string;
    country: string;
    timezone: string;
    rules: RuleRow[];
    interviewerName?: string | null;
  } | null;
  interviewer?: {
    id: string;
    name: string;
    email: string;
    timezone: string;
    rules: RuleRow[];
  } | null;
  /** The signed-in user's timezone — the grid is drawn in this zone. */
  viewerTimeZone: string;
  /** Viewer-local Sunday of the shown week (YYYY-MM-DD). */
  weekStartKey: string | null;
  days: DayColumn[];
  grid: Grid;
  textSummary: string;
  isAdmin?: boolean;
  readOnly?: boolean;
  /** Interviewers edit profile hours but do not book from this page. */
  allowBooking?: boolean;
}) {
  const isInterviewerMode = mode === "interviewer";
  /** Timezone the subject's rules/overrides are stored in. */
  const subjectTimezone =
    (isInterviewerMode ? interviewer?.timezone : profile?.timezone) ||
    viewerTimeZone;
  const subjectRules: RuleRow[] = isInterviewerMode
    ? (interviewer?.rules ?? [])
    : (profile?.rules ?? []);
  const canEdit = isInterviewerMode ? !!interviewer : !!profile;
  const canMutate = canEdit && !readOnly;
  const canBook = allowBooking && !readOnly && !isInterviewerMode && !!profile;
  const hasProfileChoices = !isInterviewerMode && profiles.length > 0;
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [tab, setTab] = useState<"week" | "rules">("week");
  const [showText, setShowText] = useState(false);
  const [booking, setBooking] = useState<{
    dateKey: string;
    hour: number;
    open: { startAt: string; endAt: string }[];
  } | null>(null);
  const [drag, setDrag] = useState<{
    dateKey: string;
    startHour: number;
    endHour: number;
    mode: "open" | "close";
    moved: boolean;
  } | null>(null);
  const [editingRule, setEditingRule] = useState<{
    id?: string;
    weekday: number;
    startMinute: number;
    endMinute: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<MeetingHover | null>(null);

  const tz = viewerTimeZone;
  const weekKey = weekStartKey ?? days[0]?.dateKey ?? null;
  const now = new Date();
  const localNow = clockInZone(now, tz);
  const nowKey = localNow.slice(0, 10);
  const nowHour = Number(localNow.slice(11, 13));
  const nowMinute = Number(localNow.slice(14, 16));

  function navigate(next: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(next)) {
      if (!v) params.delete(k);
      else params.set(k, v);
    }
    router.push(`/availability?${params.toString()}`);
  }

  // Each cell is one hour of wall-clock time in the viewer's timezone.
  const { cellMap, segmentsByCell, hours } = useMemo(() => {
    const toMs = (list: Iso[]) =>
      list.map((iv) => ({
        start: new Date(iv.startAt).getTime(),
        end: new Date(iv.endAt).getTime(),
      }));
    const open = toMs(grid.open);
    const blocked = toMs(grid.blocked);
    const booked = grid.booked
      .map((meeting) => ({
        meeting,
        start: new Date(meeting.startAt).getTime(),
        end: new Date(meeting.endAt).getTime(),
      }))
      .sort((a, b) => a.start - b.start);
    const overlaps = (
      list: { start: number; end: number }[],
      start: number,
      end: number,
    ) => list.some((iv) => iv.start < end && iv.end > start);

    const map = new Map<string, CellState>();
    const segments = new Map<string, MeetingSegment[]>();
    for (const day of days) {
      for (let hour = 0; hour < 24; hour++) {
        const start = localMinutesToUtc(day.dateKey, hour * 60, tz).getTime();
        const end = localMinutesToUtc(day.dateKey, hour * 60 + 60, tz).getTime();
        const key = `${day.dateKey}-${hour}`;
        const span = end - start;

        // Each meeting covers only the minutes it overlaps within this hour.
        const cellSegments: MeetingSegment[] = [];
        let coveredUntil = start;
        let coveredMs = 0;
        for (const iv of booked) {
          if (iv.start >= end || iv.end <= start) continue;
          const segStart = Math.max(iv.start, start);
          const segEnd = Math.min(iv.end, end);
          cellSegments.push({
            meeting: iv.meeting,
            topPct: ((segStart - start) / span) * 100,
            heightPct: ((segEnd - segStart) / span) * 100,
          });
          // Union of coverage (meetings are sorted by start).
          const from = Math.max(segStart, coveredUntil);
          if (segEnd > from) coveredMs += segEnd - from;
          coveredUntil = Math.max(coveredUntil, segEnd);
        }

        const state: CellState = overlaps(blocked, start, end)
          ? "blocked"
          : overlaps(open, start, end)
            ? "open"
            : coveredMs >= span
              ? "booked"
              : "empty";
        map.set(key, state);
        if (cellSegments.length > 0) segments.set(key, cellSegments);
      }
    }
    return {
      cellMap: map,
      segmentsByCell: segments,
      hours: Array.from({ length: 24 }, (_, i) => i),
    };
  }, [days, grid, tz]);

  // Ignore a stale hover whose stripe is gone (e.g. the week or data changed).
  const activeHover =
    hover &&
    [...segmentsByCell].some(([cellKey, segs]) =>
      segs.some((s) => `${cellKey}-${s.meeting.id}` === hover.key),
    )
      ? hover
      : null;

  /** Open intervals clipped to one viewer-local day (for the booking dialog). */
  function openIntervalsForDay(dateKey: string): Iso[] {
    const dayStart = localMinutesToUtc(dateKey, 0, tz).getTime();
    const dayEnd = localDayEndUtc(dateKey, tz).getTime();
    return grid.open.flatMap((iv) => {
      const s = Math.max(new Date(iv.startAt).getTime(), dayStart);
      const e = Math.min(new Date(iv.endAt).getTime(), dayEnd);
      return e > s
        ? [{ startAt: new Date(s).toISOString(), endAt: new Date(e).toISOString() }]
        : [];
    });
  }

  const showSubjectZone =
    !!(isInterviewerMode ? interviewer : profile) &&
    formatTimezoneLabel(subjectTimezone) !== formatTimezoneLabel(tz);
  const subjectZoneName = isInterviewerMode
    ? "interviewer"
    : profile
      ? `${profile.code}.${profile.displayName}`
      : "profile";

  /** A rule (subject-local) shown in the viewer's timezone for this week. */
  function ruleInViewerTime(rule: RuleRow, sundayKey: string) {
    const dateKey = addDaysToKey(sundayKey, rule.weekday);
    const start = localMinutesToUtc(dateKey, rule.startMinute, subjectTimezone);
    const end = localMinutesToUtc(dateKey, rule.endMinute, subjectTimezone);
    const fmt = (d: Date, withDay: boolean) =>
      timeInZone(d, tz, { ...(withDay ? { weekday: "short" } : {}), hour: "numeric", minute: "2-digit" }).toLowerCase();
    const sameDay =
      clockInZone(start, tz).slice(0, 10) === clockInZone(end, tz).slice(0, 10);
    return `${fmt(start, true).replace(/^\w/, (c) => c.toUpperCase())} – ${fmt(end, !sameDay).replace(/^\w/, (c) => c.toUpperCase())}`;
  }

  if (isInterviewerMode && !interviewer) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">
        Interviewer account not found.
      </div>
    );
  }

  if (!isInterviewerMode && profiles.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">
        {readOnly
          ? "No profiles are assigned to you."
          : "No profiles available."}
        {!readOnly && isAdmin
          ? " Add a profile first, then set its availability here."
          : ""}
      </div>
    );
  }

  function finishDrag(bookingDay?: DayColumn, shiftKey = false) {
    if (!drag || !canMutate) return;
    const current = drag;
    const startHour = Math.min(current.startHour, current.endHour);
    const endHour = Math.max(current.startHour, current.endHour) + 1;
    const dateKey = current.dateKey;
    setDrag(null);

    // Plain click on green while booking is allowed → book.
    // Shift+click or a drag clears time instead.
    if (
      current.mode === "close" &&
      !current.moved &&
      canBook &&
      !shiftKey &&
      bookingDay
    ) {
      setBooking({
        dateKey,
        hour: current.startHour,
        open: openIntervalsForDay(bookingDay.dateKey),
      });
      return;
    }

    // The drag is in the viewer's time; overrides are stored in the subject's
    // local time, so convert (a range may span two of the subject's days).
    const segments = utcRangeToLocalSegments(
      localMinutesToUtc(dateKey, startHour * 60, tz),
      localMinutesToUtc(dateKey, endHour * 60, tz),
      subjectTimezone,
    );

    setError(null);
    startTransition(async () => {
      try {
        for (const seg of segments) {
          if (current.mode === "close") {
            if (isInterviewerMode && interviewer) {
              await addInterviewerBlockOverride(seg);
            } else if (profile) {
              await addBlockOverride({ profileId: profile.id, ...seg });
            }
          } else if (isInterviewerMode && interviewer) {
            await addInterviewerOpenOverride(seg);
          } else if (profile) {
            await addOpenOverride({ profileId: profile.id, ...seg });
          }
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : current.mode === "close"
              ? "Failed to clear availability"
              : "Failed to add availability",
        );
      }
    });
  }

  return (
    <div className={cn("space-y-4", pending && "opacity-70")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            {isInterviewerMode ? "My availability" : "Availability"}
          </h1>
          <p className="text-sm text-slate-500">
            Your time: {formatTimezoneLabel(tz)}
            {isInterviewerMode && interviewer
              ? ` · ${interviewer.name}`
              : null}
          </p>
          {showSubjectZone ? (
            <p className="text-xs text-slate-400">
              {subjectZoneName} is in {formatTimezoneLabel(subjectTimezone)}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasProfileChoices ? (
            <select
              value={profile?.id ?? ""}
              onChange={(e) => navigate({ profileId: e.target.value || null })}
              className="h-9 min-w-[220px] rounded-xl border border-slate-200 bg-white px-3 text-sm"
            >
              {!profile ? (
                <option value="" disabled>
                  Select a profile…
                </option>
              ) : null}
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {countryFlag(p.country)} {p.code}.{p.displayName}
                </option>
              ))}
            </select>
          ) : null}
          <button
            type="button"
            onClick={() => setShowText(true)}
            disabled={!canEdit}
            className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Get availability as Text
          </button>
        </div>
      </div>

      {!canEdit && hasProfileChoices ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">
          Select a profile to view and edit availability.
        </div>
      ) : null}

      {error ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
          {error}
        </p>
      ) : null}

      {canEdit ? (
      <>
      <div className="inline-flex max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-1">
        <button
          type="button"
          onClick={() => setTab("week")}
          className={cn(
            "rounded-lg px-3 py-1.5 text-xs font-medium",
            tab === "week" ? "bg-white shadow-sm" : "text-slate-500",
          )}
        >
          Week grid
        </button>
        <button
          type="button"
          onClick={() => setTab("rules")}
          className={cn(
            "rounded-lg px-3 py-1.5 text-xs font-medium",
            tab === "rules" ? "bg-white shadow-sm" : "text-slate-500",
          )}
        >
          Weekly rules
        </button>
      </div>

      {tab === "week" ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="rounded-lg border border-slate-200 bg-white p-2"
                disabled={!weekKey}
                onClick={() =>
                  weekKey && navigate({ week: addDaysToKey(weekKey, -7) })
                }
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                type="button"
                className="rounded-lg border border-slate-200 bg-white p-2"
                disabled={!weekKey}
                onClick={() =>
                  weekKey && navigate({ week: addDaysToKey(weekKey, 7) })
                }
              >
                <ChevronRight className="size-4" />
              </button>
              <span className="text-sm font-medium text-slate-700">
                {weekKey
                  ? `Week of ${format(parseISO(weekKey), "MMM d, yyyy")}`
                  : null}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {readOnly
                ? "View only"
                : canBook
                  ? "Click green to book · drag empty to add · drag / Shift+click green to clear"
                  : "Drag empty to add · drag green to clear · edit weekly rules in the Rules tab"}
            </p>
          </div>

          <div
            className="overflow-auto rounded-2xl border border-slate-200 bg-white shadow-sm"
            onScroll={() => setHover(null)}
          >
            <div
              className="grid min-w-[800px]"
              style={{ gridTemplateColumns: `64px repeat(7, minmax(0, 1fr))` }}
            >
              <div className="border-b border-slate-100" />
              {days.map((d) => (
                <div
                  key={d.dateKey}
                  className="border-b border-l border-slate-100 px-2 py-3 text-center"
                >
                  <p className="text-xs uppercase text-slate-400">
                    {DAY_NAMES[d.weekday]}
                  </p>
                  <p
                    className={cn(
                      "text-sm font-semibold",
                      d.dateKey === nowKey ? "text-blue-600" : "text-slate-800",
                    )}
                  >
                    {Number(d.dateKey.slice(8, 10))}
                  </p>
                </div>
              ))}
              {hours.map((hour) => (
                <div key={hour} className="contents">
                  <div className="border-b border-slate-50 py-2 pr-2 text-right text-[11px] text-slate-400">
                    {`${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`}
                  </div>
                  {days.map((d) => {
                    const cellKey = `${d.dateKey}-${hour}`;
                    const state = cellMap.get(cellKey) ?? "empty";
                    const cellSegments = segmentsByCell.get(cellKey) ?? [];
                    const inDrag =
                      drag &&
                      drag.dateKey === d.dateKey &&
                      hour >= Math.min(drag.startHour, drag.endHour) &&
                      hour <= Math.max(drag.startHour, drag.endHour);

                    const showNow = d.dateKey === nowKey && hour === nowHour;

                    return (
                      <button
                        key={cellKey}
                        type="button"
                        className={cn(
                          "relative h-10 border-b border-l border-slate-50",
                          state === "open" && "bg-emerald-200/80 hover:bg-emerald-300/80",
                          state === "blocked" &&
                            "bg-[repeating-linear-gradient(45deg,#e2e8f0,#e2e8f0_6px,#cbd5e1_6px,#cbd5e1_12px)]",
                          state === "empty" && "hover:bg-slate-50",
                          inDrag &&
                            drag.mode === "open" &&
                            "bg-blue-200/70",
                          inDrag &&
                            drag.mode === "close" &&
                            "bg-rose-200/70",
                        )}
                        title={
                          state === "open"
                            ? canBook
                              ? "Available — click to book, drag or Shift+click to clear"
                              : "Available — drag or click to clear"
                            : state === "empty"
                              ? "Drag to add open availability"
                              : state === "blocked"
                                ? "Blocked"
                                : undefined
                        }
                        onMouseDown={() => {
                          if (!canMutate) return;
                          if (state === "empty") {
                            setDrag({
                              dateKey: d.dateKey,
                              startHour: hour,
                              endHour: hour,
                              mode: "open",
                              moved: false,
                            });
                          } else if (state === "open") {
                            setDrag({
                              dateKey: d.dateKey,
                              startHour: hour,
                              endHour: hour,
                              mode: "close",
                              moved: false,
                            });
                          }
                        }}
                        onMouseEnter={() => {
                          if (drag && drag.dateKey === d.dateKey) {
                            setDrag({
                              ...drag,
                              endHour: hour,
                              moved:
                                drag.moved || hour !== drag.startHour,
                            });
                            setHover(null);
                          }
                        }}
                        onMouseUp={(e) => {
                          if (drag) finishDrag(d, e.shiftKey);
                        }}
                      >
                        {cellSegments.map((seg) => {
                          const segKey = `${cellKey}-${seg.meeting.id}`;
                          const type = ROUND_TYPE_CONFIG[seg.meeting.type];
                          return (
                            <span
                              key={seg.meeting.id}
                              role="img"
                              aria-label={`${type.label}: ${seg.meeting.companyName}, ${seg.meeting.jobTitle}`}
                              className={cn(
                                "absolute inset-x-0 z-10 cursor-help bg-[repeating-linear-gradient(-45deg,#e2e8f0,#e2e8f0_6px,#94a3b8_6px,#94a3b8_12px)]",
                                hover?.key === segKey &&
                                  "ring-2 ring-inset ring-slate-500",
                              )}
                              style={{
                                top: `${seg.topPct}%`,
                                height: `${seg.heightPct}%`,
                              }}
                              onMouseDown={(e) => e.stopPropagation()}
                              onMouseEnter={(e) => {
                                if (drag) return;
                                setHover({
                                  key: segKey,
                                  meetings: [seg.meeting],
                                  ...tooltipPosition(
                                    e.currentTarget.getBoundingClientRect(),
                                    1,
                                  ),
                                });
                              }}
                              onMouseLeave={() =>
                                setHover((current) =>
                                  current?.key === segKey ? null : current,
                                )
                              }
                            />
                          );
                        })}
                        {showNow ? (
                          <span
                            className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-red-500"
                            style={{ top: `${(nowMinute / 60) * 100}%` }}
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          {activeHover && tab === "week" ? (
            <MeetingHoverCard
              meetings={activeHover.meetings}
              top={activeHover.top}
              left={activeHover.left}
              timeZone={tz}
            />
          ) : null}
          <div className="flex flex-wrap gap-4 text-xs text-slate-500">
            <span className="inline-flex items-center gap-2">
              <span className="size-3 rounded-sm bg-emerald-200" /> Available
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="size-3 rounded-sm bg-[repeating-linear-gradient(45deg,#e2e8f0,#e2e8f0_4px,#94a3b8_4px,#94a3b8_8px)]" />{" "}
              Booked / blocked
            </span>
          </div>
        </>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Recurring weekly rules
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Times are in {subjectZoneName}&apos;s local time (
                {formatTimezoneLabel(subjectTimezone)})
              </p>
            </div>
            {canMutate ? (
              <button
                type="button"
                onClick={() =>
                  setEditingRule({
                    weekday: 1,
                    startMinute: 10 * 60,
                    endMinute: 15 * 60,
                  })
                }
                className="h-8 rounded-lg bg-blue-600 px-3 text-xs font-medium text-white"
              >
                Add rule
              </button>
            ) : null}
          </div>
          <ul className="mt-4 space-y-2">
            {subjectRules.length === 0 ? (
              <li className="text-sm text-slate-500">No rules yet</li>
            ) : (
              subjectRules
                .slice()
                .sort(
                  (a, b) =>
                    a.weekday - b.weekday || a.startMinute - b.startMinute,
                )
                .map((r) => (
                  <li
                    key={r.id}
                    className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 text-sm"
                  >
                    <span className="font-medium text-slate-800">
                      {DAY_NAMES[r.weekday]}
                    </span>
                    <span className="text-right text-slate-600">
                      {fmtMinute(r.startMinute)} – {fmtMinute(r.endMinute)}
                      {showSubjectZone && weekKey ? (
                        <span className="block text-xs text-slate-400">
                          {ruleInViewerTime(r, weekKey)} your time
                        </span>
                      ) : null}
                    </span>
                    {canMutate ? (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          onClick={() =>
                            setEditingRule({
                              id: r.id,
                              weekday: r.weekday,
                              startMinute: r.startMinute,
                              endMinute: r.endMinute,
                            })
                          }
                        >
                          <Pencil className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          onClick={() => {
                            if (!confirm("Delete this rule?")) return;
                            startTransition(async () => {
                              if (isInterviewerMode) {
                                await deleteInterviewerAvailabilityRule(r.id);
                              } else {
                                await deleteAvailabilityRule(r.id);
                              }
                            });
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </li>
                ))
            )}
          </ul>
        </div>
      )}
      </>
      ) : null}

      {showText ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-semibold text-slate-900">
                Availability (next 7 days)
              </h3>
              <span className="text-xs text-slate-400">
                in {formatTimezoneLabel(subjectTimezone)}
              </span>
              <button
                type="button"
                onClick={() => setShowText(false)}
                className="text-sm text-slate-500"
              >
                Close
              </button>
            </div>
            <pre className="mt-4 whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
              {textSummary}
            </pre>
            <button
              type="button"
              className="mt-3 inline-flex h-9 items-center gap-2 rounded-xl bg-blue-600 px-3 text-sm font-medium text-white"
              onClick={() => navigator.clipboard.writeText(textSummary)}
            >
              <Copy className="size-4" /> Copy
            </button>
          </div>
        </div>
      ) : null}

      {booking && profile && canBook ? (
        <BookingDialog
          open
          onClose={() => setBooking(null)}
          profileId={profile.id}
          profileLabel={`${countryFlag(profile.country)} ${profile.code}.${profile.displayName}`}
          timeZone={tz}
          dateKey={booking.dateKey}
          initialHour={booking.hour}
          openIntervals={booking.open}
          isAdmin={isAdmin}
          defaultInterviewerName={profile.interviewerName ?? null}
        />
      ) : null}

      {editingRule ? (
        <RuleEditorDialog
          rule={editingRule}
          onClose={() => setEditingRule(null)}
          onSave={(data) => {
            setError(null);
            startTransition(async () => {
              try {
                if (isInterviewerMode) {
                  if (data.id) {
                    await updateInterviewerAvailabilityRule({
                      id: data.id,
                      weekday: data.weekday,
                      startMinute: data.startMinute,
                      endMinute: data.endMinute,
                    });
                  } else {
                    await createInterviewerAvailabilityRule({
                      weekday: data.weekday,
                      startMinute: data.startMinute,
                      endMinute: data.endMinute,
                    });
                  }
                } else if (profile) {
                  if (data.id) {
                    await updateAvailabilityRule({
                      id: data.id,
                      weekday: data.weekday,
                      startMinute: data.startMinute,
                      endMinute: data.endMinute,
                    });
                  } else {
                    await createAvailabilityRule({
                      profileId: profile.id,
                      weekday: data.weekday,
                      startMinute: data.startMinute,
                      endMinute: data.endMinute,
                    });
                  }
                }
                setEditingRule(null);
              } catch (err) {
                setError(err instanceof Error ? err.message : "Failed");
              }
            });
          }}
        />
      ) : null}
    </div>
  );
}

function MeetingHoverCard({
  meetings,
  top,
  left,
  timeZone,
}: {
  meetings: BookedMeeting[];
  top: number;
  left: number;
  timeZone: string;
}) {
  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 w-72 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-lg"
      style={{ top, left }}
    >
      <ul className="divide-y divide-slate-100">
        {meetings.map((meeting) => {
          const start = new Date(meeting.startAt);
          const end = new Date(meeting.endAt);
          const sameDay =
            clockInZone(start, timeZone).slice(0, 10) === clockInZone(end, timeZone).slice(0, 10);
          const type = ROUND_TYPE_CONFIG[meeting.type];
          const TypeIcon = type.icon;
          const outcome = ROUND_OUTCOME_CONFIG[meeting.outcome];
          return (
            <li key={meeting.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <TypeIcon className="size-3.5 shrink-0" style={{ color: type.color }} />
                <span>
                  {type.label}
                  {meeting.phoneCallDirection
                    ? ` · ${PHONE_CALL_DIRECTION_LABELS[meeting.phoneCallDirection]}`
                    : ""}
                </span>
                <span className="ml-auto" style={{ color: outcome.color }}>
                  {outcome.label}
                </span>
              </div>
              <p className="mt-1 text-sm font-semibold break-words text-slate-900">
                {meeting.companyName} | {meeting.jobTitle}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                {timeInZone(start, timeZone, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}
                {" – "}
                {timeInZone(end, timeZone, { ...(sameDay ? {} : { weekday: "short", month: "short", day: "numeric" }), hour: "numeric", minute: "2-digit", timeZoneName: "short" })}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                {countryFlag(meeting.profileCountry)} {meeting.profileCode}.
                {meeting.profileName}
                {meeting.interviewerName ? ` · ${meeting.interviewerName}` : ""}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function RuleEditorDialog({
  rule,
  onClose,
  onSave,
}: {
  rule: {
    id?: string;
    weekday: number;
    startMinute: number;
    endMinute: number;
  };
  onClose: () => void;
  onSave: (data: {
    id?: string;
    weekday: number;
    startMinute: number;
    endMinute: number;
  }) => void;
}) {
  const [weekday, setWeekday] = useState(rule.weekday);
  const [startMinute, setStartMinute] = useState(rule.startMinute);
  const [endMinute, setEndMinute] = useState(rule.endMinute);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <h3 className="text-lg font-semibold text-slate-900">
          {rule.id ? "Edit rule" : "Add rule"}
        </h3>
        <div className="mt-4 space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Weekday</span>
            <select
              value={weekday}
              onChange={(e) => setWeekday(Number(e.target.value))}
              className="h-10 w-full rounded-xl border px-3"
            >
              {DAY_NAMES.map((name, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Start</span>
            <input
              type="time"
              value={minuteToTime(startMinute)}
              onChange={(e) => setStartMinute(timeToMinute(e.target.value))}
              className="h-10 w-full rounded-xl border px-3"
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">End</span>
            <input
              type="time"
              value={minuteToTime(endMinute)}
              onChange={(e) => setEndMinute(timeToMinute(e.target.value))}
              className="h-10 w-full rounded-xl border px-3"
            />
          </label>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-9 rounded-xl px-4 text-sm">
            Cancel
          </button>
          <button
            type="button"
            onClick={() =>
              onSave({ id: rule.id, weekday, startMinute, endMinute })
            }
            className="h-9 rounded-xl bg-blue-600 px-4 text-sm font-medium text-white"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

function fmtMinute(m: number) {
  const h = Math.floor(m / 60);
  const min = m % 60;
  const ampm = h >= 12 ? "pm" : "am";
  const hr = ((h + 11) % 12) + 1;
  return `${hr}:${min.toString().padStart(2, "0")}${ampm}`;
}

function minuteToTime(m: number) {
  return `${Math.floor(m / 60)
    .toString()
    .padStart(2, "0")}:${(m % 60).toString().padStart(2, "0")}`;
}

function timeToMinute(t: string) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
