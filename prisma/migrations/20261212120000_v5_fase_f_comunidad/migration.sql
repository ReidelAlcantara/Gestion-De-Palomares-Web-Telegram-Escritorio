-- V5 Fase F «Comunidad y mercado 2.0» (P6) — migración aditiva y reversible
-- ============================================
-- 1) Enum NotificationType + AUCTION_WON / BADGE_EARNED: avisos por
--    bot del ganador de subasta (P6-2) y de insignia desbloqueada
--    (P6-7) — viajan por el MISMO pipeline de 15 min del bot.
-- 2) Tablas auctions + auction_bids (P6-2): subasta con cierre
--    temporal, extensión anti-sniping (2 min) y puja ganadora única.
-- 3) Tabla ratings (P6-3): reputación de comprador/vendedor SOLO tras
--    subasta verificada (SETTLED), única por (subasta, calificador).
-- 4) Tabla public_loft_profiles (P6-1): perfil público del palomar
--    opt-in con slug (la página pública vive en /loft/[slug]).
-- 5) Tablas badges + user_badges (P6-7): insignias bronce-diamante por
--    categorías, desbloqueadas por hitos reales de uso (semilla
--    versionada e idempotente desde src/lib/badges.ts).
-- 6) Tabla lost_alerts (P6-5): alerta comunitaria «se busca» con zona
--    como TEXTO (el punto de captura jamás se publica).
-- 7) market_listings + featuredAt/featuredUntil (P6-4): «el mercado
--    migra por adición de estado» — anuncio destacado por tiempo
--    limitado (tira «Destacados» del mercado).
-- Reversibilidad: DROP de las siete tablas y de las dos columnas de
-- market_listings restaura el esquema 4.31 exacto; NINGÚN modelo v4
-- se toca (adición pura — plan §2.1).
-- SQL generado con `prisma migrate diff` (deriva CERO contra el schema
-- por construcción) + cabecera explicativa.

-- CreateEnum
CREATE TYPE "AuctionStatus" AS ENUM ('OPEN', 'CLOSED', 'SETTLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RatingRole" AS ENUM ('SELLER', 'BUYER');

-- CreateEnum
CREATE TYPE "BadgeTier" AS ENUM ('BRONZE', 'SILVER', 'GOLD', 'DIAMOND');

-- CreateEnum
CREATE TYPE "BadgeCategory" AS ENUM ('PALOMAR', 'CAPTURAS', 'PEDIGRI', 'SALUD', 'COMPETICION');

-- CreateEnum
CREATE TYPE "LostAlertStatus" AS ENUM ('ACTIVE', 'FOUND', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'AUCTION_WON';
ALTER TYPE "NotificationType" ADD VALUE 'BADGE_EARNED';

-- AlterTable
ALTER TABLE "market_listings" ADD COLUMN     "featuredAt" TIMESTAMP(3),
ADD COLUMN     "featuredUntil" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "auctions" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "pigeonId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "imageUrl" TEXT,
    "startPrice" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "closesAt" TIMESTAMP(3) NOT NULL,
    "extendedTimes" INTEGER NOT NULL DEFAULT 0,
    "status" "AuctionStatus" NOT NULL DEFAULT 'OPEN',
    "winnerId" TEXT,
    "winningBidId" TEXT,
    "notifiedAt" TIMESTAMP(3),
    "unpaidMarkedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auctions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auction_bids" (
    "id" TEXT NOT NULL,
    "auctionId" TEXT NOT NULL,
    "bidderId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auction_bids_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ratings" (
    "id" TEXT NOT NULL,
    "auctionId" TEXT NOT NULL,
    "raterId" TEXT NOT NULL,
    "ratedUserId" TEXT NOT NULL,
    "role" "RatingRole" NOT NULL,
    "score" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ratings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public_loft_profiles" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "bio" TEXT,
    "coverUrl" TEXT,
    "featuredPigeons" JSONB,
    "showSeasonStats" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "public_loft_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "badges" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "category" "BadgeCategory" NOT NULL,
    "tier" "BadgeTier" NOT NULL,
    "nameEs" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "descEs" TEXT NOT NULL,
    "descEn" TEXT NOT NULL,
    "threshold" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "badges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_badges" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "badgeId" TEXT NOT NULL,
    "earnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMP(3),

    CONSTRAINT "user_badges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lost_alerts" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "pigeonId" TEXT,
    "ringNumber" TEXT,
    "zone" TEXT NOT NULL,
    "color" TEXT,
    "photoUrl" TEXT,
    "lastSeenAt" TIMESTAMP(3),
    "notes" TEXT,
    "status" "LostAlertStatus" NOT NULL DEFAULT 'ACTIVE',
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lost_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "auctions_winningBidId_key" ON "auctions"("winningBidId");

-- CreateIndex
CREATE INDEX "auctions_status_closesAt_idx" ON "auctions"("status", "closesAt");

-- CreateIndex
CREATE INDEX "auctions_sellerId_idx" ON "auctions"("sellerId");

-- CreateIndex
CREATE INDEX "auctions_createdAt_idx" ON "auctions"("createdAt");

-- CreateIndex
CREATE INDEX "auctions_winnerId_idx" ON "auctions"("winnerId");

-- CreateIndex
CREATE INDEX "auction_bids_auctionId_createdAt_idx" ON "auction_bids"("auctionId", "createdAt");

-- CreateIndex
CREATE INDEX "auction_bids_auctionId_amount_idx" ON "auction_bids"("auctionId", "amount");

-- CreateIndex
CREATE INDEX "auction_bids_bidderId_idx" ON "auction_bids"("bidderId");

-- CreateIndex
CREATE INDEX "ratings_ratedUserId_role_idx" ON "ratings"("ratedUserId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "ratings_auctionId_raterId_key" ON "ratings"("auctionId", "raterId");

-- CreateIndex
CREATE UNIQUE INDEX "public_loft_profiles_userId_key" ON "public_loft_profiles"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "public_loft_profiles_slug_key" ON "public_loft_profiles"("slug");

-- CreateIndex
CREATE INDEX "public_loft_profiles_userId_idx" ON "public_loft_profiles"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "badges_code_key" ON "badges"("code");

-- CreateIndex
CREATE INDEX "badges_category_idx" ON "badges"("category");

-- CreateIndex
CREATE UNIQUE INDEX "badges_category_tier_key" ON "badges"("category", "tier");

-- CreateIndex
CREATE INDEX "user_badges_userId_earnedAt_idx" ON "user_badges"("userId", "earnedAt");

-- CreateIndex
CREATE UNIQUE INDEX "user_badges_userId_badgeId_key" ON "user_badges"("userId", "badgeId");

-- CreateIndex
CREATE INDEX "lost_alerts_status_createdAt_idx" ON "lost_alerts"("status", "createdAt");

-- CreateIndex
CREATE INDEX "lost_alerts_userId_status_idx" ON "lost_alerts"("userId", "status");

-- CreateIndex
CREATE INDEX "market_listings_status_featuredUntil_idx" ON "market_listings"("status", "featuredUntil");

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_winnerId_fkey" FOREIGN KEY ("winnerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_pigeonId_fkey" FOREIGN KEY ("pigeonId") REFERENCES "pigeons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_winningBidId_fkey" FOREIGN KEY ("winningBidId") REFERENCES "auction_bids"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auction_bids" ADD CONSTRAINT "auction_bids_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auction_bids" ADD CONSTRAINT "auction_bids_bidderId_fkey" FOREIGN KEY ("bidderId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_raterId_fkey" FOREIGN KEY ("raterId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_ratedUserId_fkey" FOREIGN KEY ("ratedUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_loft_profiles" ADD CONSTRAINT "public_loft_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_badges" ADD CONSTRAINT "user_badges_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_badges" ADD CONSTRAINT "user_badges_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "badges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lost_alerts" ADD CONSTRAINT "lost_alerts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lost_alerts" ADD CONSTRAINT "lost_alerts_pigeonId_fkey" FOREIGN KEY ("pigeonId") REFERENCES "pigeons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

