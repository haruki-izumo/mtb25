ALTER TABLE "Application" ADD COLUMN "submittedAt" TIMESTAMP(3);

CREATE TABLE "DailyBidPlan" (
    "profileId" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "target" INTEGER NOT NULL,
    CONSTRAINT "DailyBidPlan_pkey" PRIMARY KEY ("profileId", "effectiveFrom"),
    CONSTRAINT "DailyBidPlan_target_check" CHECK ("target" BETWEEN 0 AND 10000),
    CONSTRAINT "DailyBidPlan_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
