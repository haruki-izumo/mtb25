BEGIN;
CREATE TABLE "LoginThrottle" (
  "key" TEXT PRIMARY KEY, attempts INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "LoginThrottle_expiresAt_idx" ON "LoginThrottle"("expiresAt");
CREATE TABLE "RevokedExtensionToken" (
  digest TEXT PRIMARY KEY,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "RevokedExtensionToken_expiresAt_idx" ON "RevokedExtensionToken"("expiresAt");
COMMIT;
