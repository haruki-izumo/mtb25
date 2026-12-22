import { profileAccessWhere } from "@/lib/access";
import { assignableProfileInTeam, getTeamAdminScope } from "@/lib/team-admin-scope";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const profileSelect = {
  id: true,
  code: true,
  country: true,
  displayName: true,
} as const;

export async function getTeamPageData(userId: string) {
  return prisma.$transaction(async (db) => {
  const scope = await getTeamAdminScope(db, userId);
  if (!scope) return { teamName: "Team", members: [], allProfiles: [], isAdmin: false, canAssignProfiles: false };
  const { teamId, role, teamName, canAssignProfiles } = scope;
  const isAdmin = role === "ADMIN";
  const interviewerScope = role === "INTERVIEWER";
  const handledProfile = { interviewerId: userId };
  const memberVisibleProfile = profileAccessWhere(userId, role) ?? assignableProfileInTeam(teamId);
  const [members, allProfiles] = await Promise.all([
    db.user.findMany({
      where: { teamId, ...(interviewerScope ? { OR: [
        { id: userId }, { assignedProfiles: { some: handledProfile } },
        { ownedProcesses: { some: { profile: handledProfile } } },
      ] } : {}) },
      orderBy: [{ role: "asc" }, { name: "asc" }],
      select: { id: true, name: true, email: true, role: true, avatarColor: true, timezone: true,
        assignedProfiles: { where: memberVisibleProfile, select: profileSelect },
        interviewingProfiles: { where: memberVisibleProfile, select: profileSelect } },
    }),
    canAssignProfiles ? db.profile.findMany({
      where: assignableProfileInTeam(teamId), select: profileSelect, orderBy: { code: "asc" },
    }) : Promise.resolve([]),
  ]);
  return { teamName, isAdmin, canAssignProfiles,
    members: members.map((m) => {
      const profilesById = new Map<
        string,
        { id: string; code: string; country: string; displayName: string }
      >();
      for (const p of m.assignedProfiles) profilesById.set(p.id, p);
      if (interviewerScope && m.id === userId) {
        for (const p of m.interviewingProfiles) profilesById.set(p.id, p);
      }
      const profiles = [...profilesById.values()];
      const byCountry: Record<string, number> = {};
      for (const p of profiles) {
        byCountry[p.country] = (byCountry[p.country] ?? 0) + 1;
      }
      return {
        id: m.id,
        name: m.name,
        email: m.email,
        role: m.role,
        avatarColor: m.avatarColor,
        timezone: m.timezone,
        profiles,
        byCountry,
      };
    }),
    allProfiles,
  };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
