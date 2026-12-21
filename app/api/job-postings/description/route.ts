import { auth } from "@/lib/auth";
import { JOB_POSTING_FEED_SOURCE, parseJobPostingId } from "@/lib/job-posting-rules";
import { jobPostingFeedTimes } from "@/lib/job-posting-sync";
import { prisma } from "@/lib/prisma";

function respond(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  const viewer = (await auth())?.user?.id;
  if (!viewer) return respond({ error: "Sign in to view this job." }, 401);

  const params = new URL(request.url).searchParams;
  const id = parseJobPostingId(params.get("id"));
  const type = params.get("type");
  if (!id || (type !== "saved" && type !== "feed")) return respond({ error: "Job not found." }, 404);

  const select = { description: true, fullDescription: true };
  const row = type === "saved"
    ? await prisma.savedJobPosting.findFirst({ where: { ownerId: viewer, id }, select })
    : await prisma.importedJobPosting.findFirst({
      where: { id, source: JOB_POSTING_FEED_SOURCE, lastSeenAt: { gte: jobPostingFeedTimes().freshSince } },
      select,
    });
  if (!row) return respond({ error: "This job is no longer available here." }, 404);
  return respond({ text: row.fullDescription || row.description, isExcerpt: type === "feed" && !row.fullDescription });
}
