-- V5 Fase D «Capturas pro» (P3) — migración aditiva y reversible
-- ============================================
-- 1) Capturas: jornada (roundId), rival (opt-in) y clima pro
--    (dirección/velocidad del viento + temperatura) — P3-2/P3-3/P3-4.
-- 2) Tablas seasons + season_enrollments (temporadas del usuario, P3-1).
-- 3) Tablas rounds (jornadas) + trainings + training_pigeons (P3-2/P3-5).
-- Reversibilidad: DROP de las cinco tablas + DROP COLUMN de las cinco
-- columnas nuevas de captures restaura el esquema 4.29 exacto; ningún
-- dato v4 se reescribe (capturas existentes quedan con roundId NULL =
-- «temporada por omisión», tal como exige el plan §5).

-- AlterTable: campos de jornada/rival/clima pro en capturas (P3)
ALTER TABLE "captures" ADD COLUMN "roundId" TEXT,
ADD COLUMN "rival" TEXT,
ADD COLUMN "windDirection" TEXT,
ADD COLUMN "windSpeedKmh" INTEGER,
ADD COLUMN "temperatureC" INTEGER;

-- AlterTable: índice de capturas por jornada (detalle + ranking velocidad)
CREATE INDEX "captures_roundId_idx" ON "captures"("roundId");

-- CreateTable: temporada deportiva del usuario (P3-1)
CREATE TABLE "seasons" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "notes" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable: anotación de ejemplar a temporada (P3-1)
CREATE TABLE "season_enrollments" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "pigeonId" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "season_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable: jornada (día de sueltas/capturas, P3-2)
CREATE TABLE "rounds" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "seasonId" TEXT,
    "number" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "releasePoint" TEXT,
    "distanceKm" DOUBLE PRECISION,
    "releaseTime" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rounds_pkey" PRIMARY KEY ("id")
);

-- CreateTable: entrenamiento (tirada de preparación, P3-5)
CREATE TABLE "trainings" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "distanceKm" DOUBLE PRECISION,
    "durationMin" INTEGER,
    "notes" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "trainings_pkey" PRIMARY KEY ("id")
);

-- CreateTable: pivote entrenamiento-paloma (grupo del tirón, P3-5)
CREATE TABLE "training_pigeons" (
    "id" TEXT NOT NULL,
    "trainingId" TEXT NOT NULL,
    "pigeonId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "training_pigeons_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: temporadas (sync + listado)
CREATE INDEX "seasons_userId_updatedAt_idx" ON "seasons"("userId", "updatedAt");
CREATE INDEX "seasons_userId_deletedAt_startDate_idx" ON "seasons"("userId", "deletedAt", "startDate");

-- CreateIndex: anotaciones (gestión por usuario + consulta por paloma)
CREATE INDEX "season_enrollments_userId_updatedAt_idx" ON "season_enrollments"("userId", "updatedAt");
CREATE INDEX "season_enrollments_pigeonId_idx" ON "season_enrollments"("pigeonId");

-- CreateIndex: jornadas (sync + por temporada + abiertas del selector)
CREATE INDEX "rounds_userId_updatedAt_idx" ON "rounds"("userId", "updatedAt");
CREATE INDEX "rounds_seasonId_date_idx" ON "rounds"("seasonId", "date");
CREATE INDEX "rounds_userId_status_idx" ON "rounds"("userId", "status");

-- CreateIndex: entrenamientos (sync + historial por fecha)
CREATE INDEX "trainings_userId_updatedAt_idx" ON "trainings"("userId", "updatedAt");
CREATE INDEX "trainings_userId_date_idx" ON "trainings"("userId", "date");

-- CreateIndex: pivote entrenamiento-paloma
CREATE INDEX "training_pigeons_trainingId_idx" ON "training_pigeons"("trainingId");
CREATE INDEX "training_pigeons_pigeonId_idx" ON "training_pigeons"("pigeonId");

-- CreateIndex: únicos de las anotaciones y del pivote
CREATE UNIQUE INDEX "season_enrollments_seasonId_pigeonId_key" ON "season_enrollments"("seasonId", "pigeonId");
CREATE UNIQUE INDEX "training_pigeons_trainingId_pigeonId_key" ON "training_pigeons"("trainingId", "pigeonId");

-- AddForeignKey: capturas → jornadas (SET NULL: borrar la jornada no
-- rompe la captura, la deja como suelta de la temporada por omisión)
ALTER TABLE "captures" ADD CONSTRAINT "captures_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "rounds"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey: temporadas → usuarios (cascade del dueño)
ALTER TABLE "seasons" ADD CONSTRAINT "seasons_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: anotaciones → temporada (cascade) y → paloma (cascade).
-- userId queda como columna plana indexada (patrón PigeonKinshipCache:
-- sin FK a users — el aislamiento lo garantiza la query por userId).
ALTER TABLE "season_enrollments" ADD CONSTRAINT "season_enrollments_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "seasons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "season_enrollments" ADD CONSTRAINT "season_enrollments_pigeonId_fkey" FOREIGN KEY ("pigeonId") REFERENCES "pigeons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: jornadas → usuario (cascade) y → temporada (SET NULL:
-- borrar la temporada deja sus jornadas como sueltas — la por omisión)
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "seasons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey: entrenamientos → usuario (cascade)
ALTER TABLE "trainings" ADD CONSTRAINT "trainings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: pivote → entrenamiento y → paloma (ambos cascade)
ALTER TABLE "training_pigeons" ADD CONSTRAINT "training_pigeons_trainingId_fkey" FOREIGN KEY ("trainingId") REFERENCES "trainings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "training_pigeons" ADD CONSTRAINT "training_pigeons_pigeonId_fkey" FOREIGN KEY ("pigeonId") REFERENCES "pigeons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
