ALTER TABLE "ChatMessage" ADD COLUMN "mentionedUserIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
CREATE TABLE "ChatConversationMute" (
  "userId" TEXT NOT NULL, "teamId" TEXT NOT NULL,
  "kind" VARCHAR(8) NOT NULL CHECK ("kind" IN ('direct','group')), "conversationId" TEXT NOT NULL,
  CONSTRAINT "ChatConversationMute_pkey" PRIMARY KEY ("userId", "teamId", "kind", "conversationId"),
  CONSTRAINT "ChatConversationMute_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ChatConversationMute_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ChatConversationMute_teamId_idx" ON "ChatConversationMute"("teamId");
