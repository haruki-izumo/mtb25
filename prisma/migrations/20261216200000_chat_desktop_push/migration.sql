CREATE TABLE "ChatPushSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" VARCHAR(2048) NOT NULL,
    "p256dh" VARCHAR(100) NOT NULL,
    "auth" VARCHAR(40) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatPushSubscription_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ChatPushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ChatPushSubscription_endpoint_key" ON "ChatPushSubscription"("endpoint");
CREATE INDEX "ChatPushSubscription_userId_idx" ON "ChatPushSubscription"("userId");
