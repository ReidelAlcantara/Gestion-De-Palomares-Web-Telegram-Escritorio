-- V5 Fase H «Telemetría e integraciones» (P7) — migración aditiva y reversible
-- ============================================
-- 1) Columna pigeons.chipCode (P7-4): código de chip/RFID del
--    ejemplar, OPCIONAL y sin unicidad (los espacios de códigos de
--    chip no son globales; imponer unique inventaría conflictos
--    falsos y rompería la historia v4) + índice (userId, chipCode)
--    para la búsqueda de ejemplar por chip.
-- 2) Tabla api_tokens (P7-1): tokens de API v1 del usuario — el
--    SHA-256 del token (unique, lookup O(1)), prefijo visible,
--    contador de uso y revocación fail-closed (revokedAt NULL =
--    activo, exigido en CADA autenticación).
-- 3) Tabla gps_tracks (P7-2): pistas GPX/KML importadas — resumen
--    deportivo relacional (puntos/distancia haversine/duración) y
--    el archivo ORIGINAL comprimido (gzip+base64) en una sola
--    columna de bytes, con límite duro en src/lib/tracks.ts
--    (adaptación documentada del «GPX comprimidos fuera de la BD
--    relacional» del plan para el despliegue Hobby actual).
-- Reversibilidad: DROP de las dos tablas y del índice/columna de
-- pigeons restaura el esquema 4.33 exacto; NINGÚN modelo v4/v5
-- previo se toca (adición pura — plan §2.1).
-- Generada con prisma migrate diff --from-schema (esquema 4.33
-- exacto de git) --to-schema (esquema 5.0): deriva CERO contra el
-- esquema por construcción (misma técnica de las Fases B-F).

-- AlterTable: chip/RFID del ejemplar (P7-4)
ALTER TABLE "pigeons" ADD COLUMN     "chipCode" TEXT;

-- CreateTable: tokens de API v1 (P7-1)
CREATE TABLE "api_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "usageCount" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable: pistas GPS importadas (P7-2)
CREATE TABLE "gps_tracks" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sourceFormat" TEXT NOT NULL DEFAULT 'gpx',
    "pointCount" INTEGER NOT NULL DEFAULT 0,
    "distanceM" DOUBLE PRECISION,
    "durationSec" INTEGER,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "elevationGainM" DOUBLE PRECISION,
    "contentCompressed" TEXT NOT NULL,
    "contentBytes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gps_tracks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "api_tokens_tokenHash_key" ON "api_tokens"("tokenHash");
CREATE INDEX "api_tokens_userId_createdAt_idx" ON "api_tokens"("userId", "createdAt");
CREATE INDEX "gps_tracks_userId_createdAt_idx" ON "gps_tracks"("userId", "createdAt");
CREATE INDEX "pigeons_userId_chipCode_idx" ON "pigeons"("userId", "chipCode");

-- AddForeignKey: los tokens y las pistas mueren con el usuario
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "gps_tracks" ADD CONSTRAINT "gps_tracks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
