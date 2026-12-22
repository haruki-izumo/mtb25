import { JOB_POSTING_FEED_MIN_INTERVAL_MS } from "./job-posting-rules";

type FeedState = {
  lastAttemptAt: Date;
  lastSuccessAt: Date | null;
  lastPartial: boolean;
};

const ATTEMPT_GRACE_MS = 5 * 60_000;

/** The feed attempt time also marks the start of in-flight refreshes. */
export function jobFeedFreshness(state: FeedState | undefined, now: Date) {
  const success = state?.lastSuccessAt;
  const time = now.getTime();
  const attempt = state?.lastAttemptAt.getTime();
  const unsyncedAttempt = attempt != null && (!success || attempt > success.getTime());
  return {
    stale: !!success && time - success.getTime() >= 2 * JOB_POSTING_FEED_MIN_INTERVAL_MS,
    partial: !!success && !!state?.lastPartial,
    refreshing: unsyncedAttempt && time - attempt < ATTEMPT_GRACE_MS,
    incomplete: unsyncedAttempt && time - attempt >= ATTEMPT_GRACE_MS,
  };
}
