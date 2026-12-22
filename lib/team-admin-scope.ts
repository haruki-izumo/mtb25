import { Prisma } from "@prisma/client";

type ScopeDb = Pick<Prisma.TransactionClient, "user" | "team">;
export const serializableTeamWrite = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };

export async function getTeamAdminScope(db: ScopeDb, userId: string) {
  const actor = await db.user.findUnique({
    where: { id: userId }, select: { role: true, teamId: true, team: { select: { name: true } } },
  });
  if (!actor) return null;
  const teamCount = await db.team.count();
  if (!actor.teamId && teamCount !== 0) return null;
  return { role: actor.role, teamId: actor.teamId, teamName: actor.team?.name ?? "Team",
    canAssignProfiles: actor.role === "ADMIN" && teamCount === (actor.teamId ? 1 : 0) };
}

export async function requireTeamAdminScope(db: ScopeDb, userId: string) {
  const scope = await getTeamAdminScope(db, userId);
  if (scope?.role !== "ADMIN") throw new Error("You do not manage this team");
  return scope;
}

export function assertProfileAssignmentEnabled(scope: { canAssignProfiles: boolean }) {
  if (!scope.canAssignProfiles) throw new Error("Profile assignments are available only in the single-organization setup");
}

export function assignableProfileInTeam(teamId: string | null): Prisma.ProfileWhereInput {
  const outside: Prisma.UserWhereInput = teamId === null
    ? { teamId: { not: null } }
    : { OR: [{ teamId: null }, { teamId: { not: teamId } }] };
  return {
    assignedMembers: { none: outside },
    OR: [{ interviewerId: null }, { interviewer: { is: { teamId } } }],
  };
}
