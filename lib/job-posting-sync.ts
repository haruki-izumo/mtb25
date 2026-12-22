import { prisma } from "@/lib/prisma";
import { fetchJobPostingSource, type JobFeedSource } from "@/lib/job-posting-feed";
import {
  JOB_POSTING_FEED_MIN_INTERVAL_MS, JOB_POSTING_FEED_RETENTION_MS, JOB_FEED_SOURCES,
} from "@/lib/job-posting-rules";

export function jobPostingFeedTimes(now = new Date()) {
  return {
    freshSince: new Date(now.getTime() - JOB_POSTING_FEED_RETENTION_MS),
    refreshBefore: new Date(now.getTime() - JOB_POSTING_FEED_MIN_INTERVAL_MS),
  };
}

async function syncSource(source: JobFeedSource, now: Date, load: typeof fetchJobPostingSource) {
  const { freshSince, refreshBefore } = jobPostingFeedTimes(now);
  // One attempt per provider per hour across app instances, without holding
  // a DB transaction open while requesting external pages.
  const [claimed] = await prisma.$queryRaw<{ continuationCursor: string | null }[]>`
    INSERT INTO "JobPostingFeedSync" ("source", "lastAttemptAt")
    VALUES (${source}, ${now})
    ON CONFLICT ("source") DO UPDATE SET "lastAttemptAt" = EXCLUDED."lastAttemptAt"
    WHERE "JobPostingFeedSync"."lastAttemptAt" <= ${refreshBefore}
    RETURNING "continuationCursor"
  `;
  if (!claimed) return { source, status: "skipped" as const, count: 0 };
  try {
    const { jobs, removedIds, cursor, partial } = await load(source, { now, cursor: claimed.continuationCursor });
    for (let i = 0; i < jobs.length; i += 60) {
      await prisma.$transaction(jobs.slice(i, i + 60).map(({ sourceId, ...details }) =>
        prisma.importedJobPosting.upsert({
          where: { source_sourceId: { source, sourceId } },
          create: { ...details, source, sourceId, lastSeenAt: now, remoteVerified: true },
          update: { ...details, source, lastSeenAt: now, remoteVerified: true },
        })));
    }
    await prisma.$transaction([
      // A rejected revision is hidden immediately. A source outage never
      // purges another source's listings or touches private saved copies.
      prisma.importedJobPosting.deleteMany({
        where: { source, OR: [{ lastSeenAt: { lt: freshSince } }, { expiresAt: { lte: now } }, { sourceId: { in: removedIds } }] },
      }),
      prisma.jobPostingFeedSync.update({
        where: { source },
        data: { lastSuccessAt: now, continuationCursor: cursor, lastPartial: partial },
      }),
    ]);
    return { source, status: partial ? "partial" as const : "synced" as const, count: jobs.length };
  } catch {
    // Don't log provider bodies or credentials.
    console.error(`[job-posting-sync] Could not refresh ${source}.`);
    return { source, status: "failed" as const, count: 0 };
  }
}

export async function syncJobPostings(load = fetchJobPostingSource, now = new Date()) {
  const sources = await Promise.all(JOB_FEED_SOURCES.map(({ name }) => syncSource(name, now, load)));
  return { sources, count: sources.reduce((sum, item) => sum + item.count, 0) };
}
