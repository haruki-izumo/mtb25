import { prisma } from "@/lib/prisma";
import { requireExtensionUser } from "@/lib/rb5/auth-jwt";
import { RESUME_TEMPLATES } from "@/lib/rb5/pdf";
import { getProfileForUser } from "@/lib/rb5/profile-adapter";
import { jsonError, jsonOk, optionsOk } from "@/lib/rb5/http";

export function OPTIONS() {
  return optionsOk();
}

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireExtensionUser(req);
    const { id } = await ctx.params;
    const url = new URL(req.url);
    const full = url.searchParams.get("full") === "1";
    const profile = await getProfileForUser(id, user.uid, user.role, { full });
    if (!profile) {
      return jsonError(Object.assign(new Error("Profile not found"), { status: 404 }));
    }
    return jsonOk(profile);
  } catch (err) {
    return jsonError(err, 401);
  }
}

/** Extension Settings > Resume Style. Only resumeTemplateId is editable here. */
export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireExtensionUser(req);
    const { id } = await ctx.params;
    const body = (await req.json()) as { resumeTemplateId?: unknown };
    const resumeTemplateId = String(body.resumeTemplateId || "");
    if (!RESUME_TEMPLATES.some((t) => t.id === resumeTemplateId)) {
      return jsonError(
        Object.assign(new Error("Unknown resume style"), { status: 400 }),
      );
    }
    const profile = await getProfileForUser(id, user.uid, user.role);
    if (!profile) {
      return jsonError(Object.assign(new Error("Profile not found"), { status: 404 }));
    }
    await prisma.profile.update({ where: { id }, data: { resumeTemplateId } });
    return jsonOk({ ok: true, resumeTemplateId });
  } catch (err) {
    return jsonError(err);
  }
}
