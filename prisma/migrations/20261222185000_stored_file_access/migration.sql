BEGIN;
ALTER TABLE "StoredFile"
  ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'legacy',
  ADD COLUMN "scopeId" TEXT,
  ADD COLUMN "uploaderId" TEXT;

ALTER TABLE "StoredFile" ADD CONSTRAINT "StoredFile_scope_check" CHECK (
  ("scope" = 'legacy' AND "scopeId" IS NULL AND "uploaderId" IS NULL) OR
  ("scope" = 'pending' AND "scopeId" IS NULL AND "uploaderId" IS NOT NULL) OR
  ("scope" IN ('profile', 'application', 'project') AND "scopeId" IS NOT NULL)
);
CREATE INDEX "StoredFile_scope_scopeId_idx" ON "StoredFile"("scope", "scopeId");

-- Existing server-generated and project attachments take precedence over
-- user-supplied interview links. Conflicts and orphan rows stay quarantined.
WITH refs AS (
  SELECT "resumeFileUrl" AS url, 'profile'::text AS scope, id AS target, 1 AS priority FROM "Profile"
  UNION ALL SELECT "resumePdfUrl", 'application', id, 1 FROM "Application"
  UNION ALL SELECT "coverPdfUrl", 'application', id, 1 FROM "Application"
  UNION ALL SELECT "url", 'project', "projectId", 1 FROM "ProjectAttachment"
  UNION ALL SELECT "resumeFileUrl", 'profile', "profileId", 2 FROM "InterviewProcess"
), valid AS (
  SELECT DISTINCT split_part(url, '/', 3) AS file_id, scope, target, priority
  FROM refs WHERE url ~ '^/files/[A-Za-z0-9_-]{1,128}/[^/?#]+$'
    AND length(split_part(url, '/', 4)) BETWEEN 1 AND 300
), ranked AS (
  SELECT *, MIN(priority) OVER (PARTITION BY file_id) AS preferred FROM valid
), resolved AS (
  SELECT file_id, MIN(scope) AS scope, MIN(target) AS target
  FROM ranked WHERE priority = preferred GROUP BY file_id HAVING COUNT(*) = 1
)
UPDATE "StoredFile" f SET "scope" = r.scope, "scopeId" = r.target
FROM resolved r WHERE f.id = r.file_id;
COMMIT;
