ALTER TABLE "ImportedJobPosting"
  ADD COLUMN "remoteVerified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "expiresAt" TIMESTAMP(3);
ALTER TABLE "JobPostingFeedSync"
  ADD COLUMN "continuationCursor" TEXT,
  ADD COLUMN "lastPartial" BOOLEAN NOT NULL DEFAULT false;
DELETE FROM "JobPostingFeedSync" WHERE "source" = 'Jobicy';
