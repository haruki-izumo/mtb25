import type { Prisma, ProcessStatus, Role } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";
import { profileAccessWhere } from "@/lib/access";
import { activityTimeZone } from "@/lib/application-activity";
import {
  ACTIVE_FOLLOW_UP_STATUSES, FOLLOW_UP_PAGE_SIZE, MAX_FOLLOW_UP_PAGE,
  type FollowUpTab,
} from "@/lib/follow-up-rules";
import { prisma } from "@/lib/prisma";

const profileSummary = { id: true, code: true, displayName: true } as const;
const personSummary = { id: true, name: true } as const;
const applicationSelect = {
  id: true,
  company: true,
  jobTitle: true,
  status: true,
  updatedAt: true,
  followUpDueOn: true,
  followUpNote: true,
  owner: { select: personSummary },
  followUpOwner: { select: { ...personSummary, role: true } },
  profile: { select: profileSummary },
} satisfies Prisma.ApplicationSelect;
export type FollowUpApplication = Prisma.ApplicationGetPayload<{ select: typeof applicationSelect }>;

const interviewProcessSelect = {
  id: true,
  companyName: true,
  jobTitle: true,
  status: true,
  profile: { select: profileSummary },
  owner: { select: personSummary },
} satisfies Prisma.InterviewProcessSelect;
const roundSelect = {
  id: true,
  startAt: true,
  type: true,
  process: { select: interviewProcessSelect },
} satisfies Prisma.RoundSelect;

const followUpProcesses: ProcessStatus[] = ["NEXT_STEP", "ASSESSMENT", "RESCHEDULE"];
const openProcesses: ProcessStatus[] = ["FIRST_STEP", "NEXT_ROUND", "OFFER", ...followUpProcesses];

function unpack<T>(rows: T[], page: number) {
  return {
    items: rows.slice(0, FOLLOW_UP_PAGE_SIZE),
    hasNext: rows.length > FOLLOW_UP_PAGE_SIZE && page < MAX_FOLLOW_UP_PAGE,
  };
}

function pagination(page: number) {
  return { skip: (page - 1) * FOLLOW_UP_PAGE_SIZE, take: FOLLOW_UP_PAGE_SIZE + 1 };
}

export async function getFollowUpQueue({
  user, tab, page = 1, interviewPage = 1, now = new Date(),
}: {
  user: { id: string; name?: string | null; role: Role; timezone?: string };
  tab: FollowUpTab;
  page?: number;
  interviewPage?: number;
  now?: Date;
}) {
  const timeZone = activityTimeZone(user.timezone);
  const todayKey = formatInTimeZone(now, timeZone, "yyyy-MM-dd");
  const today = new Date(todayKey + "T00:00:00.000Z");
  const access = profileAccessWhere(user.id, user.role);
  const scope = access ? { profile: access } : {};
  const scheduledRoundWhere = { startAt: { gte: now }, outcome: "PENDING" } as const;

  const appWhere: Prisma.ApplicationWhereInput = {
    ...scope,
    status: { in: ACTIVE_FOLLOW_UP_STATUSES },
    followUpDueOn: tab === "missing" ? null : tab === "scheduled" ? { gt: today } : { lte: today },
  };
  const [applications, rounds, missingInterviews] = await Promise.all([
    tab !== "interviews" ? prisma.application.findMany({
      where: appWhere,
      orderBy: tab === "missing" ? [{ createdAt: "desc" }, { id: "desc" }] : [{ followUpDueOn: "asc" }, { id: "asc" }],
      select: applicationSelect,
      ...pagination(page),
    }) : [],
    tab === "interviews" ? prisma.round.findMany({
      where: {
        ...scheduledRoundWhere,
        process: { ...scope, status: { in: openProcesses } },
      },
      orderBy: [{ startAt: "asc" }, { id: "asc" }],
      select: roundSelect,
      ...pagination(page),
    }) : [],
    tab === "missing" ? prisma.interviewProcess.findMany({
      where: {
        ...scope,
        status: { in: followUpProcesses },
        rounds: { none: scheduledRoundWhere },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      select: interviewProcessSelect,
      ...pagination(interviewPage),
    }) : [],
  ]);

  const appPage = unpack(applications, page);
  const profiles = appPage.items.length
    ? await prisma.profile.findMany({
      where: { ...access, id: { in: [...new Set(appPage.items.map((row) => row.profile.id))] } },
      select: {
        id: true,
        assignedMembers: {
          where: { role: { in: ["ADMIN", "MEMBER"] } },
          select: personSummary,
          orderBy: [{ name: "asc" }, { id: "asc" }],
        },
      },
    }) : [];
  const eligibleByProfile = new Map(profiles.map((profile) => {
    const people = profile.assignedMembers;
    return [
      profile.id,
      user.role === "ADMIN" && !people.some((person) => person.id === user.id)
        ? [{ id: user.id, name: user.name || "You" }, ...people]
        : people,
    ];
  }));
  return {
    todayKey, timeZone,
    applications: { ...appPage, items: appPage.items.map((row) => {
      const currentOwners = eligibleByProfile.get(row.profile.id) ?? [];
      const assigned = row.followUpOwner;
      return {
        ...row,
        followUpOwner: assigned && (assigned.role === "ADMIN" ||
          currentOwners.some((person) => person.id === assigned.id)) ? assigned : null,
        eligibleOwners: user.role === "INTERVIEWER" ? [] : currentOwners,
      };
    }) },
    rounds: unpack(rounds, page),
    missingInterviews: unpack(missingInterviews, interviewPage),
  };
}
