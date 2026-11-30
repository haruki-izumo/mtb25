-- CreateEnum
CREATE TYPE "PhoneCallDirection" AS ENUM ('INCOMING', 'OUTGOING');

-- AlterTable
ALTER TABLE "Round" ADD COLUMN     "phoneCallDirection" "PhoneCallDirection";
