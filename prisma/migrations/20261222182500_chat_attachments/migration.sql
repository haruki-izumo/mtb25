CREATE TABLE "ChatAttachment" (
  "id" TEXT NOT NULL PRIMARY KEY, "messageId" TEXT NOT NULL UNIQUE,
  "fileName" VARCHAR(180) NOT NULL, "mimeType" VARCHAR(30) NOT NULL,
  "sizeBytes" INTEGER NOT NULL, "contents" BYTEA NOT NULL,
  CONSTRAINT "ChatAttachment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ChatAttachment_size_check" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 5242880 AND octet_length("contents") = "sizeBytes"),
  CONSTRAINT "ChatAttachment_type_check" CHECK ("mimeType" IN ('image/png','image/jpeg','image/webp','application/pdf'))
);
