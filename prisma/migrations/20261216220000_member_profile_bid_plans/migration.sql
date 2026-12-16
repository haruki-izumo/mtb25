BEGIN;

CREATE TABLE "MemberDailyBidPlan" (
    "profileId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "target" INTEGER NOT NULL,
    CONSTRAINT "MemberDailyBidPlan_pkey" PRIMARY KEY ("profileId", "memberId", "effectiveFrom"),
    CONSTRAINT "MemberDailyBidPlan_target_check" CHECK ("target" BETWEEN 0 AND 10000),
    CONSTRAINT "MemberDailyBidPlan_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MemberDailyBidPlan_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "MemberDailyBidPlan_memberId_idx" ON "MemberDailyBidPlan"("memberId");

-- Move the target forward only where the current assignment identifies one recipient.
-- Never create a personal missed-target alert for a date before cutover.
WITH sole_assignee AS (
    SELECT a."A" AS "profileId", min(a."B") AS "memberId"
    FROM "_ProfileAssignments" a JOIN "User" u ON u."id" = a."B"
    WHERE u."role" IN ('ADMIN', 'MEMBER')
    GROUP BY a."A" HAVING count(*) = 1
), cutover AS (
    SELECT sa.*, (((CURRENT_TIMESTAMP AT TIME ZONE tz.name)::date + 1)::timestamp
        AT TIME ZONE tz.name) AT TIME ZONE 'UTC' AS "startAt"
    FROM sole_assignee sa JOIN "Profile" p ON p."id" = sa."profileId"
    CROSS JOIN LATERAL (
        SELECT COALESCE((SELECT name FROM pg_timezone_names WHERE name = p."timezone"),
                        'America/New_York') AS name
    ) tz
    WHERE EXISTS (SELECT 1 FROM "DailyBidPlan" l WHERE l."profileId" = sa."profileId")
), revisions AS (
    SELECT l."profileId", c."memberId", greatest(l."effectiveFrom", c."startAt") AS "startAt",
           l."effectiveFrom", l."target"
    FROM cutover c JOIN "DailyBidPlan" l ON l."profileId" = c."profileId"
)
INSERT INTO "MemberDailyBidPlan" ("profileId", "memberId", "effectiveFrom", "target")
SELECT DISTINCT ON ("profileId", "memberId", "startAt") "profileId", "memberId", "startAt", "target"
FROM revisions ORDER BY "profileId", "memberId", "startAt", "effectiveFrom" DESC;

COMMIT;
