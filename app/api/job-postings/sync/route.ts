import { timingSafeEqual } from "node:crypto";
import { syncJobPostings } from "@/lib/job-posting-sync";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const token = process.env.JOB_POSTING_SYNC_SECRET;
  if (!token || token.length < 32) return Response.json({ error: "Job posting sync is not configured." }, { status: 503 });
  const authorization = request.headers.get("authorization");
  const expected = Buffer.from("Bearer " + token);
  const provided = Buffer.from(authorization ?? "");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const result = await syncJobPostings();
    return Response.json(result, { status: result.sources.every(({ status }) => status === "failed" || status === "skipped") &&
      result.sources.some(({ status }) => status === "failed") ? 502 : 200 });
  } catch {
    // Don't log imported contents, bearer tokens, or provider response bodies.
    console.error("[job-posting-sync] Could not refresh the job posting feed.");
    return Response.json({ error: "Job feed refresh failed; existing saved jobs are unchanged." }, { status: 502 });
  }
}
