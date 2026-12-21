import type { ApplicationStatus } from "@prisma/client";

export const FOLLOW_UP_TABS = [
  { id: "due", label: "Due & overdue" },
  { id: "scheduled", label: "Scheduled follow-ups" },
  { id: "interviews", label: "Upcoming interviews" },
  { id: "missing", label: "Missing next step" },
] as const;
export type FollowUpTab = (typeof FOLLOW_UP_TABS)[number]["id"];

// Saved jobs are not yet in motion, and rejected/withdrawn jobs are closed.
export const ACTIVE_FOLLOW_UP_STATUSES: ApplicationStatus[] = [
  "APPLIED", "SCREENING", "INTERVIEWING", "OFFER",
];

export const FOLLOW_UP_PAGE_SIZE = 20;
export const MAX_FOLLOW_UP_PAGE = 5_000;

export function parseFollowUpTab(value?: string): FollowUpTab {
  return FOLLOW_UP_TABS.find((tab) => tab.id === value)?.id ?? "due";
}

export function parseFollowUpPage(value?: string) {
  return value && /^[1-9]\d{0,3}$/.test(value) && Number(value) <= MAX_FOLLOW_UP_PAGE
    ? Number(value)
    : 1;
}

// A calendar date, not an instant. UTC midnight is only Prisma's encoding
// of PostgreSQL DATE; all UI date labels use the same calendar date.
export function parseFollowUpDate(value: string) {
  if (!/^(?:19\d\d|20\d\d|21\d\d)-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? date
    : null;
}

export function followUpHref(tab: FollowUpTab, page = 1, interviewPage = 1) {
  const params = new URLSearchParams({ tab });
  if (page > 1) params.set("page", String(page));
  if (interviewPage > 1) params.set("interviewPage", String(interviewPage));
  return "/follow-ups?" + params.toString();
}
