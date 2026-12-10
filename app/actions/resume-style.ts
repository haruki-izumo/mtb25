"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertCanAccessProfile, requireSession } from "@/lib/auth-helpers";
import { deleteStoredFileByUrl, saveStoredFile } from "@/lib/file-storage";
import { buildResumePdf, RESUME_TEMPLATES } from "@/lib/rb5/pdf";
import { getPromptProfileForUser } from "@/lib/rb5/profile-adapter";

/**
 * Builds the profile's own resume PDF in the chosen style from its saved data
 * (no AI involved), stores it as the profile's resume, and makes the style the
 * profile's default for job-specific resumes generated later.
 */
export async function generateProfileResume(input: {
  profileId: string;
  resumeTemplateId: string;
}): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const session = await requireSession();
  const profileId = String(input.profileId || "");
  const template = RESUME_TEMPLATES.find((t) => t.id === input.resumeTemplateId);
  if (!template) return { ok: false, error: "Unknown resume style" };

  try {
    await assertCanAccessProfile(session.user.id, session.user.role, profileId);
  } catch {
    return { ok: false, error: "You don't have access to this profile" };
  }
  const loaded = await getPromptProfileForUser(
    profileId,
    session.user.id,
    session.user.role,
  );
  if (!loaded) return { ok: false, error: "Profile not found" };

  const { db, prompt } = loaded;
  let url: string;
  try {
    const pdf = await buildResumePdf(
      {
        contact: {
          full_name: db.fullName,
          email: prompt.email,
          phone: prompt.phone,
          location: prompt.location,
          linkedin: prompt.linkedin,
          github: prompt.github,
        },
        // Experiences are ordered newest first.
        headline_role: prompt.experience?.[0]?.role || "",
        experience: prompt.experience,
        education: prompt.education,
        certifications: prompt.certifications,
      },
      template.id,
    );
    url = await saveStoredFile({
      fileName: `${db.fullName} Resume.pdf`,
      contentType: "application/pdf",
      data: Buffer.from(pdf.file, "base64"),
    });
    await prisma.profile.update({
      where: { id: profileId },
      data: { resumeFileUrl: url, resumeTemplateId: template.id },
    });
  } catch (err) {
    console.error("generateProfileResume failed", err);
    return { ok: false, error: "Could not generate the resume" };
  }

  // The previous resume is replaced, not kept.
  await deleteStoredFileByUrl(db.resumeFileUrl).catch(() => {});
  revalidatePath("/profiles");
  revalidatePath("/settings");
  return { ok: true, url };
}
