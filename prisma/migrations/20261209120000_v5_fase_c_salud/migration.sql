-- V5 Fase C «Salud 2.0» (P2) — migración aditiva y reversible
-- ============================================
-- 1) Retirada en Treatment: snapshot de días + ventana precalculada.
-- 2) Tablas health_protocols + health_protocol_pigeons (calendario sanitario P2-1).
-- 3) Tabla medication_stock (botiquín P2-3).
-- 4) Enum NotificationType + HEALTH_PROTOCOL (recordatorios por bot).
-- Reversibilidad: DROP de las tres tablas y de las columnas nuevas
-- restaura el esquema 4.28 exacto; ningún dato v4 se reescribe.

-- AlterTable: retirada en tratamientos (P2-2)
ALTER TABLE "treatments" ADD COLUMN "withdrawalDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "withdrawalUntil" TIMESTAMP(3);

-- AlterTable: índice de la compuerta de retirada (userId + ventana)
CREATE INDEX "treatments_userId_withdrawalUntil_idx" ON "treatments"("userId", "withdrawalUntil");

-- CreateTable: protocolo sanitario preventivo (P2-1)
CREATE TABLE "health_protocols" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "medication" TEXT NOT NULL,
    "dosage" TEXT,
    "intervalDays" INTEGER NOT NULL,
    "anchorDate" TIMESTAMP(3) NOT NULL,
    "isAllLoft" BOOLEAN NOT NULL DEFAULT true,
    "withdrawalDays" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "health_protocols_pkey" PRIMARY KEY ("id")
);

-- CreateTable: pivote protocolo-paloma (grupo destinatario)
CREATE TABLE "health_protocol_pigeons" (
    "id" TEXT NOT NULL,
    "protocolId" TEXT NOT NULL,
    "pigeonId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "health_protocol_pigeons_pkey" PRIMARY KEY ("id")
);

-- CreateTable: stock de medicamentos (P2-3)
CREATE TABLE "medication_stock" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "medication" TEXT NOT NULL,
    "presentation" TEXT NOT NULL DEFAULT 'FRASCO',
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "initialQuantity" INTEGER NOT NULL DEFAULT 0,
    "expiryDate" TIMESTAMP(3),
    "notes" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "medication_stock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: protocolos
CREATE INDEX "health_protocols_userId_active_anchorDate_idx" ON "health_protocols"("userId", "active", "anchorDate");
CREATE INDEX "health_protocols_userId_updatedAt_idx" ON "health_protocols"("userId", "updatedAt");

-- CreateIndex: pivote protocolo-paloma
CREATE UNIQUE INDEX "health_protocol_pigeons_protocolId_pigeonId_key" ON "health_protocol_pigeons"("protocolId", "pigeonId");
CREATE INDEX "health_protocol_pigeons_protocolId_idx" ON "health_protocol_pigeons"("protocolId");
CREATE INDEX "health_protocol_pigeons_pigeonId_idx" ON "health_protocol_pigeons"("pigeonId");

-- CreateIndex: stock
CREATE INDEX "medication_stock_userId_deletedAt_medication_idx" ON "medication_stock"("userId", "deletedAt", "medication");
CREATE INDEX "medication_stock_userId_expiryDate_idx" ON "medication_stock"("userId", "expiryDate");

-- AddForeignKey
ALTER TABLE "health_protocols" ADD CONSTRAINT "health_protocols_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "health_protocol_pigeons" ADD CONSTRAINT "health_protocol_pigeons_protocolId_fkey" FOREIGN KEY ("protocolId") REFERENCES "health_protocols"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "health_protocol_pigeons" ADD CONSTRAINT "health_protocol_pigeons_pigeonId_fkey" FOREIGN KEY ("pigeonId") REFERENCES "pigeons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "medication_stock" ADD CONSTRAINT "medication_stock_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterEnum: nuevo tipo de notificación para recordatorios del calendario
-- (PostgreSQL 12+ permite ADD VALUE dentro de la transacción de migración;
-- Neon ejecuta PG 15+, por lo que el ALTER TYPE es seguro aquí).
ALTER TYPE "NotificationType" ADD VALUE 'HEALTH_PROTOCOL';
