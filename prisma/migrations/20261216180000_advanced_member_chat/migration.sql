ALTER TABLE "ChatMessage"
  ADD COLUMN "readAt" TIMESTAMP(3),
  ADD COLUMN "editedAt" TIMESTAMP(3),
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD COLUMN "replyToId" TEXT,
  ADD CONSTRAINT "ChatMessage_replyToId_fkey" FOREIGN KEY ("replyToId")
    REFERENCES "ChatMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "ChatMessage_recipientId_senderId_readAt_idx"
  ON "ChatMessage"("recipientId", "senderId", "readAt");
CREATE INDEX "ChatMessage_replyToId_idx" ON "ChatMessage"("replyToId");

CREATE TABLE "ChatReaction" (
    "messageId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "emoji" VARCHAR(16) NOT NULL,
    CONSTRAINT "ChatReaction_pkey" PRIMARY KEY ("messageId", "memberId"),
    CONSTRAINT "ChatReaction_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChatReaction_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ChatReaction_memberId_idx" ON "ChatReaction"("memberId");
