-- V5 Fase E «Liga digital y clubes» (P4) — migración aditiva y reversible
-- ============================================
-- 1) Tablas clubs + club_memberships + club_invite_codes (P4-1):
--    el club con slug público, membresías por código anti-replay y roles.
-- 2) Tablas tournaments + tournament_rounds (P4-2): torneos de temporada
--    con puntuación configurable (JSON) y jornadas.
-- 3) Tablas tournament_results + tournament_result_audits (P4-3):
--    posiciones cargadas por el organizador + auditoría de cambios.
-- 4) Tabla club_enrollments (P4-6): inscripción con compuerta de retirada
--    (P2-2) y consentimiento explícito del miembro.
-- Reversibilidad: DROP de las siete tablas restaura el esquema 4.30
-- exacto; NINGÚN modelo v4 se toca (adición pura — plan §2.1).

-- CreateTable: club digital con slug público (P4-1)
CREATE TABLE "clubs" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "logo" TEXT,
    "rules" TEXT,
    "location" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clubs_pkey" PRIMARY KEY ("id")
);

-- CreateTable: membresía de club (roles organizador/miembro, P4-1)
CREATE TABLE "club_memberships" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'MEMBER',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "club_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable: código de invitación de club (hash, un solo uso, P4-1)
CREATE TABLE "club_invite_codes" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "consumedBy" TEXT,

    CONSTRAINT "club_invite_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable: torneo de temporada con puntuación configurable (P4-2)
CREATE TABLE "tournaments" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "scoring" JSONB NOT NULL,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tournaments_pkey" PRIMARY KEY ("id")
);

-- CreateTable: jornada de torneo (P4-2)
CREATE TABLE "tournament_rounds" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "releasePoint" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tournament_rounds_pkey" PRIMARY KEY ("id")
);

-- CreateTable: resultado de torneo cargado por el organizador (P4-3)
CREATE TABLE "tournament_results" (
    "id" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "pigeonId" TEXT,
    "pigeonName" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "notes" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tournament_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable: auditoría de cambios de resultados (P4-3, solo append)
CREATE TABLE "tournament_result_audits" (
    "id" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tournament_result_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable: inscripción a torneo con compuerta de retirada (P4-6)
CREATE TABLE "club_enrollments" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "pigeonId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "paid" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "rejectReason" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "club_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: clubs
CREATE UNIQUE INDEX "clubs_slug_key" ON "clubs"("slug");
CREATE INDEX "clubs_ownerId_idx" ON "clubs"("ownerId");
CREATE INDEX "clubs_deletedAt_idx" ON "clubs"("deletedAt");

-- CreateIndex: membresías
CREATE UNIQUE INDEX "club_memberships_clubId_userId_key" ON "club_memberships"("clubId", "userId");
CREATE INDEX "club_memberships_userId_status_idx" ON "club_memberships"("userId", "status");
CREATE INDEX "club_memberships_clubId_status_idx" ON "club_memberships"("clubId", "status");

-- CreateIndex: códigos de invitación
CREATE UNIQUE INDEX "club_invite_codes_codeHash_key" ON "club_invite_codes"("codeHash");
CREATE INDEX "club_invite_codes_clubId_idx" ON "club_invite_codes"("clubId");
CREATE INDEX "club_invite_codes_expiresAt_idx" ON "club_invite_codes"("expiresAt");

-- CreateIndex: torneos
CREATE INDEX "tournaments_clubId_status_idx" ON "tournaments"("clubId", "status");
CREATE INDEX "tournaments_clubId_deletedAt_createdAt_idx" ON "tournaments"("clubId", "deletedAt", "createdAt");

-- CreateIndex: jornadas de torneo
CREATE INDEX "tournament_rounds_tournamentId_number_idx" ON "tournament_rounds"("tournamentId", "number");
CREATE INDEX "tournament_rounds_tournamentId_status_idx" ON "tournament_rounds"("tournamentId", "status");

-- CreateIndex: resultados
CREATE UNIQUE INDEX "tournament_results_roundId_memberId_position_key" ON "tournament_results"("roundId", "memberId", "position");
CREATE INDEX "tournament_results_roundId_position_idx" ON "tournament_results"("roundId", "position");
CREATE INDEX "tournament_results_memberId_idx" ON "tournament_results"("memberId");

-- CreateIndex: auditoría
CREATE INDEX "tournament_result_audits_roundId_createdAt_idx" ON "tournament_result_audits"("roundId", "createdAt");

-- CreateIndex: inscripciones
CREATE UNIQUE INDEX "club_enrollments_tournamentId_pigeonId_key" ON "club_enrollments"("tournamentId", "pigeonId");
CREATE INDEX "club_enrollments_tournamentId_status_idx" ON "club_enrollments"("tournamentId", "status");
CREATE INDEX "club_enrollments_memberId_idx" ON "club_enrollments"("memberId");

-- AddForeignKey: clubs → users (fundador)
ALTER TABLE "clubs" ADD CONSTRAINT "clubs_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: membresías → clubs/users
ALTER TABLE "club_memberships" ADD CONSTRAINT "club_memberships_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "club_memberships" ADD CONSTRAINT "club_memberships_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: códigos → clubs
ALTER TABLE "club_invite_codes" ADD CONSTRAINT "club_invite_codes_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: torneos → clubs
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: jornadas → torneos
ALTER TABLE "tournament_rounds" ADD CONSTRAINT "tournament_rounds_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: resultados → jornadas/palomas/miembros
ALTER TABLE "tournament_results" ADD CONSTRAINT "tournament_results_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "tournament_rounds"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tournament_results" ADD CONSTRAINT "tournament_results_pigeonId_fkey" FOREIGN KEY ("pigeonId") REFERENCES "pigeons"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "tournament_results" ADD CONSTRAINT "tournament_results_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: auditoría → jornadas/organizador
ALTER TABLE "tournament_result_audits" ADD CONSTRAINT "tournament_result_audits_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "tournament_rounds"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tournament_result_audits" ADD CONSTRAINT "tournament_result_audits_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: inscripciones → torneos/miembros/palomas
ALTER TABLE "club_enrollments" ADD CONSTRAINT "club_enrollments_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "club_enrollments" ADD CONSTRAINT "club_enrollments_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "club_enrollments" ADD CONSTRAINT "club_enrollments_pigeonId_fkey" FOREIGN KEY ("pigeonId") REFERENCES "pigeons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
