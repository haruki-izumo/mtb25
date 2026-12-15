import { fromZonedTime } from "date-fns-tz";
import type { Role, RoundType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { memberDirectoryWhere, processAccessWhere } from "@/lib/access";
import {
  dayRangeInZone,
  DEFAULT_TIMEZONE,
  shiftDateKey,
  weekRangeInZone,
} from "@/lib/timezone";

export async function getMeetingsWeek(params: {
  userId: string;
  role: Role;
  weekStart?: string;
  memberId?: string;
  profileId?: string;
  roundTypes?: RoundType[];
  mode?: "week" | "day";
  day?: string;
}) {
  const viewer = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { timezone: true },
  });
  const timeZone = viewer?.timezone || DEFAULT_TIMEZONE;
  const anchor = !params.weekStart
    ? new Date()
    : /^\d{4}-\d{2}-\d{2}$/.test(params.weekStart)
      ? fromZonedTime(`${params.weekStart}T12:00:00`, timeZone)
      : new Date(params.weekStart);
  const week = weekRangeInZone(anchor, timeZone);
  const day =
    params.mode === "day" && params.day
      ? dayRangeInZone(params.day, timeZone)
      : null;
  const rangeStart = day?.start ?? week.start;
  const rangeEnd = day?.end ?? week.end;

  const rounds = await prisma.round.findMany({
    where: {
      startAt: { gte: rangeStart, lte: rangeEnd },
      process: {
        ...processAccessWhere(params.userId, params.role),
        ...(params.memberId ? { ownerMemberId: params.memberId } : {}),
        ...(params.profileId ? { profileId: params.profileId } : {}),
      },
      ...(params.roundTypes?.length
        ? { type: { in: params.roundTypes } }
        : {}),
    },
    include: {
      process: {
        include: {
          profile: {
            select: { id: true, code: true, displayName: true, country: true },
          },
          owner: { select: { id: true, name: true, avatarColor: true } },
        },
      },
    },
    orderBy: { startAt: "asc" },
  });

  const [profiles, members] = await Promise.all([
    prisma.profile.findMany({
      where: processAccessWhere(params.userId, params.role).profile,
      select: { id: true, code: true, displayName: true, country: true },
      orderBy: { code: "asc" },
    }),
    prisma.user.findMany({
      where: memberDirectoryWhere(params.userId, params.role),
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return {
    timeZone,
    weekStart: week.start.toISOString(),
    weekEnd: week.end.toISOString(),
    days: Array.from({ length: 7 }, (_, i) =>
      fromZonedTime(
        `${shiftDateKey(week.weekStartKey, i)}T12:00:00`,
        timeZone,
      ).toISOString(),
    ),
    rounds: rounds.map((r) => ({
      id: r.id,
      type: r.type,
      outcome: r.outcome,
      startAt: r.startAt.toISOString(),
      endAt: r.endAt.toISOString(),
      interviewerName: r.interviewerName,
      meetingLink: r.meetingLink,
      phoneCallDirection: r.phoneCallDirection,
      phoneNumber: r.phoneNumber,
      companyName: r.process.companyName,
      jobTitle: r.process.jobTitle,
      status: r.process.status,
      profile: r.process.profile,
      owner: r.process.owner,
    })),
    profiles,
    members,
  };
}
