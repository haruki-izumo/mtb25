BEGIN;
ALTER TABLE "ChatAttachment" ADD COLUMN "storageTeamId" TEXT;
UPDATE "ChatAttachment" AS a
SET "storageTeamId" = COALESCE(g."teamId", u."teamId")
FROM "ChatMessage" m JOIN "User" u ON u.id = m."senderId"
LEFT JOIN "ChatGroup" g ON g.id = m."groupId"
WHERE m.id = a."messageId";
CREATE INDEX "ChatAttachment_storageTeamId_idx" ON "ChatAttachment"("storageTeamId");
CREATE TABLE "ChatUploadAdmission" (
  "userId" TEXT PRIMARY KEY, "teamId" TEXT NOT NULL, "windowStartedAt" TIMESTAMP(3) NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 6), "leaseToken" TEXT, "leaseUntil" TIMESTAMP(3),
  CONSTRAINT "ChatUploadAdmission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ChatUploadAdmission_teamId_leaseUntil_idx" ON "ChatUploadAdmission"("teamId", "leaseUntil");
COMMIT;
