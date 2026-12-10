import { AppShell } from "@/components/layout/app-shell";
import { SettingsForm } from "@/components/settings/settings-form";
import { ResumeStyleSettings } from "@/components/settings/resume-style-settings";
import { profileAccessWhere } from "@/lib/access";
import { requireSession } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { normalizeTemplateId, RESUME_TEMPLATES } from "@/lib/rb5/pdf";
import { getPreferredTimezone } from "@/app/actions/settings";

export default async function SettingsPage() {
  const session = await requireSession();
  const timezone = await getPreferredTimezone();

  // Interviewers don't generate resumes.
  const profiles =
    session.user.role === "INTERVIEWER"
      ? []
      : await prisma.profile.findMany({
          where: profileAccessWhere(session.user.id, session.user.role),
          orderBy: { code: "asc" },
          select: {
            id: true,
            code: true,
            displayName: true,
            resumeTemplateId: true,
          },
        });

  return (
    <AppShell>
      <SettingsForm
        email={session.user.email ?? ""}
        name={session.user.name ?? ""}
        timezone={timezone}
      >
        {profiles.length ? (
          <ResumeStyleSettings
            templates={RESUME_TEMPLATES}
            profiles={profiles.map((p) => ({
              id: p.id,
              label: `${p.code} · ${p.displayName}`,
              resumeTemplateId: normalizeTemplateId(p.resumeTemplateId),
            }))}
          />
        ) : null}
      </SettingsForm>
    </AppShell>
  );
}
