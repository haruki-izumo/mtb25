import { prisma } from "@/lib/prisma";
import { requireExtensionUser } from "@/lib/rb5/auth-jwt";
import { jsonError, jsonOk, optionsOk } from "@/lib/rb5/http";

export function OPTIONS() {
  return optionsOk();
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireExtensionUser(req);
    const { id } = await ctx.params;
    const body = (await req.json().catch(() => ({}))) as { submitted?: boolean };
    const scope = { id, ...(user.role === "ADMIN" ? {} : { ownerId: user.uid }) };
    const submitted = Boolean(body.submitted);
    // Keep the first submission time on retries; clear it if the user unmarks it.
    const changed = await prisma.application.updateMany({
      where: { ...scope, submitted: !submitted },
      data: { submitted, submittedAt: submitted ? new Date() : null },
    });
    if (!changed.count && !await prisma.application.findFirst({ where: scope, select: { id: true } })) {
      return jsonError(Object.assign(new Error("Not found"), { status: 404 }));
    }
    return jsonOk({ ok: true });
  } catch (err) {
    return jsonError(err, 401);
  }
}
