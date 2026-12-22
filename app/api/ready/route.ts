import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
let pending: Promise<boolean> | undefined;
let last: { ok: boolean; at: number } | undefined;

function checkDb() {
  if (last && Date.now() - last.at < 2000) return Promise.resolve(last.ok);
  if (!pending) {
    pending = prisma.$transaction(async (db) => {
      await db.$queryRaw`SELECT 1`;
      return true;
    }, { maxWait: 600, timeout: 1000 })
      .catch(() => false)
      .then(ok => { last = { ok, at: Date.now() }; return ok; })
      .finally(() => { pending = undefined; });
  }
  return pending;
}

export async function GET() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), 1800); });
    const ok = await Promise.race([checkDb(), deadline]);
    return Response.json({ ok }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
  } finally { if (timer) clearTimeout(timer); }
}
