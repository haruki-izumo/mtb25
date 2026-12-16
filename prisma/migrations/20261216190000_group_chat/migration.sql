BEGIN;

CREATE TABLE "ChatGroup" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "teamId" TEXT NOT NULL,
    "managerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatGroup_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ChatGroup_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChatGroup_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "ChatGroupMember" (
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readCreatedAt" TIMESTAMP(3),
    "readMessageId" TEXT,
    CONSTRAINT "ChatGroupMember_pkey" PRIMARY KEY ("groupId", "userId"),
    CONSTRAINT "ChatGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ChatGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChatGroupMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ChatGroup_teamId_idx" ON "ChatGroup"("teamId");
CREATE INDEX "ChatGroup_managerId_idx" ON "ChatGroup"("managerId");
CREATE INDEX "ChatGroupMember_userId_idx" ON "ChatGroupMember"("userId");

ALTER TABLE "ChatMessage"
  ALTER COLUMN "recipientId" DROP NOT NULL,
  ADD COLUMN "groupId" TEXT,
  ADD CONSTRAINT "ChatMessage_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ChatGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ChatMessage_direct_or_group" CHECK (("recipientId" IS NULL) <> ("groupId" IS NULL));
CREATE INDEX "ChatMessage_groupId_createdAt_id_idx" ON "ChatMessage"("groupId", "createdAt", "id");

COMMIT;
