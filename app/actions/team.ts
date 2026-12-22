"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth-helpers";
import { assertProfileAssignmentEnabled, assignableProfileInTeam, requireTeamAdminScope, serializableTeamWrite } from "@/lib/team-admin-scope";
import { AVATAR_COLORS } from "@/lib/team";

const inviteSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email(),
  role: z.enum(["ADMIN", "MEMBER", "INTERVIEWER"]),
  password: z.string().min(8).max(100),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  timezone: z.string().min(1).optional(),
});

const updateSchema = z.object({
  memberId: z.string().min(1),
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email(),
  role: z.enum(["ADMIN", "MEMBER", "INTERVIEWER"]),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  timezone: z.string().min(1).optional(),
  newPassword: z.string().max(100).optional(),
});

function friendlyPrismaError(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      throw new Error("A member with that email already exists");
    }
  }
  throw err instanceof Error ? err : new Error("Request failed");
}

export async function inviteMember(input: z.infer<typeof inviteSchema>) {
  const session = await requireRole(["ADMIN"]);
  const parsed = inviteSchema.parse(input);
  const passwordHash = await bcrypt.hash(parsed.password, 10);
  const avatarColor =
    parsed.avatarColor ??
    AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

  try {
    await prisma.$transaction(async (tx) => {
      const { teamId } = await requireTeamAdminScope(tx, session.user.id);
      await tx.user.create({ data: {
        name: parsed.name, email: parsed.email.toLowerCase(), role: parsed.role, passwordHash,
        teamId, avatarColor, timezone: parsed.timezone ?? "America/New_York",
      } });
    }, serializableTeamWrite);
  } catch (err) {
    friendlyPrismaError(err);
  }

  revalidatePath("/team");
}

export async function updateMember(input: z.infer<typeof updateSchema>) {
  const session = await requireRole(["ADMIN"]);
  const parsed = updateSchema.parse(input);

  const data: Prisma.UserUpdateInput = {
    name: parsed.name,
    email: parsed.email.toLowerCase(),
    role: parsed.role,
    avatarColor: parsed.avatarColor,
    ...(parsed.timezone ? { timezone: parsed.timezone } : {}),
  };

  if (parsed.newPassword) {
    if (parsed.newPassword.length < 8) {
      throw new Error("New password must be at least 8 characters");
    }
    data.passwordHash = await bcrypt.hash(parsed.newPassword, 10);
  }

  try {
    await prisma.$transaction(async (tx) => {
      const { teamId } = await requireTeamAdminScope(tx, session.user.id);
      const target = await tx.user.findFirst({ where: { id: parsed.memberId, teamId }, select: { id: true, role: true } });
      if (!target) throw new Error("Member not found");
      if (target.role === "ADMIN" && parsed.role !== "ADMIN" &&
          await tx.user.count({ where: { teamId, role: "ADMIN" } }) <= 1) throw new Error("Cannot demote the last admin");
      await tx.user.update({ where: { id: target.id, teamId }, data: {
        ...data,
        ...(parsed.newPassword || target.role !== parsed.role ? { sessionVersion: { increment: 1 } } : {}),
        ...(target.role !== "INTERVIEWER" && parsed.role === "INTERVIEWER" ? { assignedProfiles: { set: [] } } : {}),
      } });
    }, serializableTeamWrite);
  } catch (err) {
    friendlyPrismaError(err);
  }

  revalidatePath("/team");
  revalidatePath("/settings");
}

export type RemoveMemberResult =
  | { ok: true }
  | { ok: false; error: string };

export async function removeMember(
  memberId: string,
): Promise<RemoveMemberResult> {
  try {
    const session = await requireRole(["ADMIN"]);
    z.string().min(1).parse(memberId);

    if (memberId === session.user.id) {
      return { ok: false, error: "You cannot remove yourself" };
    }

    await prisma.$transaction(async (tx) => {
      const scope = await requireTeamAdminScope(tx, session.user.id);
      const { teamId } = scope;
      const target = await tx.user.findFirst({ where: { id: memberId, teamId }, select: { role: true } });
      if (!target) throw new Error("Member not found");
      if (target.role === "ADMIN" && await tx.user.count({ where: { teamId, role: "ADMIN" } }) <= 1) {
        throw new Error("Cannot remove the last admin");
      }
      if (!scope.canAssignProfiles && (
        await tx.interviewProcess.count({ where: { ownerMemberId: memberId } }) ||
        await tx.round.count({ where: { bookedById: memberId } }) ||
        await tx.profile.count({ where: { OR: [{ interviewerId: memberId }, { assignedMembers: { some: { id: memberId } } }] } })
      )) throw new Error("Resolve this member’s shared profile and interview assignments before removing them");
      await tx.interviewProcess.updateMany({
        where: { ownerMemberId: memberId },
        data: { ownerMemberId: session.user.id },
      });
      await tx.round.updateMany({
        where: { bookedById: memberId },
        data: { bookedById: session.user.id },
      });
      await tx.profile.updateMany({
        where: { interviewerId: memberId },
        data: { interviewerId: null },
      });
      await tx.userAvailabilityRule.deleteMany({ where: { userId: memberId } });
      await tx.userAvailabilityOverride.deleteMany({
        where: { userId: memberId },
      });
      await tx.user.update({
        where: { id: memberId, teamId },
        data: { assignedProfiles: { set: [] } },
      });
      await tx.user.delete({ where: { id: memberId, teamId } });
    }, serializableTeamWrite);

    revalidatePath("/team");
    revalidatePath("/interviews");
    revalidatePath("/meetings");
    revalidatePath("/profiles");
    revalidatePath("/availability");
    return { ok: true };
  } catch (err) {
    // Don't swallow Next.js control-flow errors (e.g. redirect from requireRole)
    if (
      err &&
      typeof err === "object" &&
      "digest" in err &&
      typeof (err as { digest?: string }).digest === "string" &&
      (err as { digest: string }).digest.startsWith("NEXT_")
    ) {
      throw err;
    }
    console.error("removeMember failed", err);
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to remove member",
    };
  }
}

export async function setMemberProfileAssignments(input: {
  memberId: string;
  profileIds: string[];
}) {
  const session = await requireRole(["ADMIN"]);
  const memberId = z.string().min(1).parse(input.memberId);
  const profileIds = [...new Set(z.array(z.string().min(1)).max(500).parse(input.profileIds))];
  await prisma.$transaction(async (tx) => {
    const scope = await requireTeamAdminScope(tx, session.user.id);
    assertProfileAssignmentEnabled(scope);
    const target = await tx.user.findFirst({
      where: { id: memberId, teamId: scope.teamId, role: { in: ["ADMIN", "MEMBER"] } },
      select: { id: true, assignedProfiles: { select: { id: true } } },
    });
    if (!target) throw new Error("Assignable member not found");
    const affected = [...new Set([...profileIds, ...target.assignedProfiles.map(p => p.id)])];
    if (affected.length && await tx.profile.count({ where: { id: { in: affected }, ...assignableProfileInTeam(scope.teamId) } }) !== affected.length) {
      throw new Error("One or more profiles are not available for assignment");
    }
    await tx.user.update({
      where: { id: target.id, teamId: scope.teamId },
      data: { assignedProfiles: { set: profileIds.map(id => ({ id })) } },
    });
  }, serializableTeamWrite);
  revalidatePath("/team");
  revalidatePath("/profiles");
}
