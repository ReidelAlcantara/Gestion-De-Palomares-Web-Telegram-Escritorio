-- CreateEnum
CREATE TYPE "LoftRole" AS ENUM ('OWNER', 'CAREGIVER');

-- CreateEnum
CREATE TYPE "LoftMemberStatus" AS ENUM ('INVITED', 'ACTIVE', 'REVOKED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "locale" TEXT NOT NULL DEFAULT 'es';

-- CreateTable
CREATE TABLE "loft_members" (
    "id" TEXT NOT NULL,
    "loftId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "role" "LoftRole" NOT NULL DEFAULT 'CAREGIVER',
    "status" "LoftMemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "loft_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loft_invite_codes" (
    "id" TEXT NOT NULL,
    "loftId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "consumedBy" TEXT,

    CONSTRAINT "loft_invite_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "loft_members_memberId_idx" ON "loft_members"("memberId");

-- CreateIndex
CREATE INDEX "loft_members_status_idx" ON "loft_members"("status");

-- CreateIndex
CREATE UNIQUE INDEX "loft_members_loftId_memberId_key" ON "loft_members"("loftId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "loft_invite_codes_codeHash_key" ON "loft_invite_codes"("codeHash");

-- CreateIndex
CREATE INDEX "loft_invite_codes_loftId_idx" ON "loft_invite_codes"("loftId");

-- CreateIndex
CREATE INDEX "loft_invite_codes_expiresAt_idx" ON "loft_invite_codes"("expiresAt");

-- AddForeignKey
ALTER TABLE "loft_members" ADD CONSTRAINT "loft_members_loftId_fkey" FOREIGN KEY ("loftId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loft_members" ADD CONSTRAINT "loft_members_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

