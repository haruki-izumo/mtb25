CREATE TYPE "JobPostingRegion" AS ENUM ('US', 'EU', 'PH');

CREATE TABLE "SavedJobPosting" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "company" TEXT NOT NULL,
  "location" TEXT NOT NULL DEFAULT '',
  "sourceUrl" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "regions" "JobPostingRegion"[] NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SavedJobPosting_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SavedJobPosting_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "ImportedJobPosting" (
  "id" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "company" TEXT NOT NULL,
  "location" TEXT NOT NULL DEFAULT '',
  "sourceUrl" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "regions" "JobPostingRegion"[] NOT NULL,
  "publishedAt" TIMESTAMP(3),
  "lastSeenAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ImportedJobPosting_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SavedJobPosting_ownerId_sourceUrl_key" ON "SavedJobPosting"("ownerId", "sourceUrl");
CREATE INDEX "SavedJobPosting_ownerId_createdAt_id_idx" ON "SavedJobPosting"("ownerId", "createdAt", "id");
CREATE UNIQUE INDEX "ImportedJobPosting_source_sourceId_key" ON "ImportedJobPosting"("source", "sourceId");
CREATE INDEX "ImportedJobPosting_publishedAt_createdAt_id_idx" ON "ImportedJobPosting"("publishedAt", "createdAt", "id");
CREATE INDEX "ImportedJobPosting_lastSeenAt_idx" ON "ImportedJobPosting"("lastSeenAt");

CREATE TABLE "JobPostingFeedSync" (
  "source" TEXT NOT NULL,
  "lastAttemptAt" TIMESTAMP(3) NOT NULL,
  "lastSuccessAt" TIMESTAMP(3),
  CONSTRAINT "JobPostingFeedSync_pkey" PRIMARY KEY ("source")
);
