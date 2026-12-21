import { prisma } from "@/lib/prisma";
import { fetchJobPostingFeed } from "@/lib/job-posting-feed";
import {
  JOB_POSTING_FEED_MIN_INTERVAL_MS, JOB_POSTING_FEED_RETENTION_MS, JOB_POSTING_FEED_SOURCE,
} from "@/lib/job-posting-rules";

export function jobPostingFeedTimes(now = new Date()) {
  return {
    freshSince: new Date(now.getTime() - JOB_POSTING_FEED_RETENTION_MS),
    refreshBefore: new Date(now.getTime() - JOB_POSTING_FEED_MIN_INTERVAL_MS),
  };
}

export async function syncJobPostings(load = fetchJobPostingFeed, now = new Date()) {
  const { freshSince, refreshBefore } = jobPostingFeedTimes(now);

  // The conditional write claims a time slot atomically across app instances, then
  // releases the connection before making HTTP requests. Failures still use a slot.
  const claimed = await prisma.$executeRaw`
    INSERT INTO "JobPostingFeedSync" ("source", "lastAttemptAt")
    VALUES (${JOB_POSTING_FEED_SOURCE}, ${now})
    ON CONFLICT ("source") DO UPDATE SET "lastAttemptAt" = EXCLUDED."lastAttemptAt"
    WHERE "JobPostingFeedSync"."lastAttemptAt" <= ${refreshBefore}
  `;
  if (!claimed) return { status: "skipped" as const, count: 0 };
  const jobs = await load();
  await prisma.$transaction([
    ...jobs.map(({ source, sourceId, ...details }) => prisma.importedJobPosting.upsert({
      where: { source_sourceId: { source, sourceId } },
      create: { source, sourceId, ...details, lastSeenAt: now },
      update: { ...details, lastSeenAt: now },
    })),
    // Imported copies are a rolling feed; deleting old copies never touches anyone's saved jobs.
    prisma.importedJobPosting.deleteMany({
      where: { source: JOB_POSTING_FEED_SOURCE, lastSeenAt: { lt: freshSince } },
    }),
    prisma.jobPostingFeedSync.update({
      where: { source: JOB_POSTING_FEED_SOURCE }, data: { lastSuccessAt: now },
    }),
  ]);

  return { status: "synced" as const, count: jobs.length };
}
