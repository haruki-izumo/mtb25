// One shot for Render Cron Jobs. The app owns the per-board retry/cooldown policy.
import { pathToFileURL } from "node:url";

export async function refreshJobFeed({ endpoint, secret, request = fetch }) {
  let url;
  try { url = new URL(endpoint); } catch { throw new Error("Missing or invalid JOB_POSTING_SYNC_URL."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      url.pathname !== "/api/job-postings/sync" || typeof secret !== "string" || secret.length < 32) {
    throw new Error("Configure an HTTPS sync endpoint and a secret of at least 32 characters.");
  }
  let response;
  try {
    response = await request(url, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(180_000),
    });
  } catch {
    throw new Error("The job sync endpoint could not be reached.");
  }
  if (!response.ok) throw new Error(`The job sync endpoint returned HTTP ${response.status}.`);
  const result = await response.json().catch(() => null);
  const known = ["synced", "partial", "skipped", "failed"];
  if (!Array.isArray(result?.sources) || !result.sources.length ||
      result.sources.some((source) => !known.includes(source?.status))) {
    throw new Error("The job sync endpoint returned an unexpected result.");
  }
  return Object.fromEntries(known.map(status => [status, result.sources.filter(s => s.status === status).length]));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const outcome = await refreshJobFeed({ endpoint: process.env.JOB_POSTING_SYNC_URL, secret: process.env.JOB_POSTING_SYNC_SECRET });
    console.log("Job feed refresh:", JSON.stringify(outcome));
    if (outcome.failed) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
