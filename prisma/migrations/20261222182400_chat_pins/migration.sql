ALTER TABLE "ChatMessage" ADD COLUMN "pinnedAt" TIMESTAMP(3);
CREATE INDEX "ChatMessage_direct_pin_idx" ON "ChatMessage" ("senderId","recipientId","pinnedAt" DESC,"id") WHERE "pinnedAt" IS NOT NULL AND "deletedAt" IS NULL;
CREATE INDEX "ChatMessage_group_pin_idx" ON "ChatMessage" ("groupId","pinnedAt" DESC,"id") WHERE "pinnedAt" IS NOT NULL AND "deletedAt" IS NULL;
