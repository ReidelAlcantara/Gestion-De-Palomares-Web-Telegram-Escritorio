-- AlterTable
ALTER TABLE "pigeons" ADD COLUMN     "coi" DOUBLE PRECISION,
ADD COLUMN     "coiComputedAt" TIMESTAMP(3),
ADD COLUMN     "coiDepth" INTEGER,
ADD COLUMN     "eyeColor" TEXT,
ADD COLUMN     "featherPattern" TEXT,
ADD COLUMN     "lineageName" TEXT;

-- CreateTable
CREATE TABLE "lineages" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "origin" TEXT,
    "foundedYear" INTEGER,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lineages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pigeon_kinship_cache" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "aId" TEXT NOT NULL,
    "bId" TEXT NOT NULL,
    "coi" DOUBLE PRECISION NOT NULL,
    "aAncestorsAt" TIMESTAMP(3) NOT NULL,
    "bAncestorsAt" TIMESTAMP(3) NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pigeon_kinship_cache_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lineages_userId_createdAt_id_idx" ON "lineages"("userId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "lineages_userId_name_key" ON "lineages"("userId", "name");

-- CreateIndex
CREATE INDEX "pigeon_kinship_cache_userId_computedAt_idx" ON "pigeon_kinship_cache"("userId", "computedAt");

-- CreateIndex
CREATE UNIQUE INDEX "pigeon_kinship_cache_userId_aId_bId_key" ON "pigeon_kinship_cache"("userId", "aId", "bId");

-- CreateIndex
CREATE INDEX "pigeons_lineageName_idx" ON "pigeons"("lineageName");

-- AddForeignKey
ALTER TABLE "lineages" ADD CONSTRAINT "lineages_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pigeon_kinship_cache" ADD CONSTRAINT "pigeon_kinship_cache_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

