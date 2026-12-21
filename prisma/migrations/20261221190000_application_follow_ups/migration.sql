ALTER TABLE "Application"
  ADD COLUMN "followUpDueOn" DATE,
  ADD COLUMN "followUpNote" TEXT,
  ADD COLUMN "followUpOwnerId" TEXT;

ALTER TABLE "Application"
  ADD CONSTRAINT "Application_followUpOwnerId_fkey"
  FOREIGN KEY ("followUpOwnerId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Application_followUpDueOn_id_idx" ON "Application"("followUpDueOn", "id");
CREATE INDEX "Application_followUpOwnerId_idx" ON "Application"("followUpOwnerId");
