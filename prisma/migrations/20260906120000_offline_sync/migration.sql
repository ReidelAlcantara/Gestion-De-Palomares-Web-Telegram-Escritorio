-- v3.8.0 — Sync offline bidireccional
-- 1) Soft delete en las 5 entidades sincronizadas: los DELETE pasan a ser
--    UPDATE deletedAt (tumba). El pull delta devuelve las tumbas para que el
--    cliente elimine su copia local. Nunca más hard delete en estas tablas
--    (excepto settings/reset, que borra todo y además sube el epoch de sync).
-- 2) Índice compuesto (userId, updatedAt): soporta el pull delta por usuario.
-- 3) sync_state: epoch por usuario (invalidación total de cachés locales).
-- 4) sync_op_log: idempotencia del push (clientOpId único por operación).

ALTER TABLE "pigeons" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "breedings" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "treatments" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "captures" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "transactions" ADD COLUMN "deletedAt" TIMESTAMP(3);

CREATE INDEX "pigeons_userId_updatedAt_idx" ON "pigeons"("userId", "updatedAt");
CREATE INDEX "breedings_userId_updatedAt_idx" ON "breedings"("userId", "updatedAt");
CREATE INDEX "treatments_userId_updatedAt_idx" ON "treatments"("userId", "updatedAt");
CREATE INDEX "captures_userId_updatedAt_idx" ON "captures"("userId", "updatedAt");
CREATE INDEX "transactions_userId_updatedAt_idx" ON "transactions"("userId", "updatedAt");

-- CreateTable (sync_state)
CREATE TABLE "sync_state" (
    "userId" TEXT NOT NULL,
    "epoch" INTEGER NOT NULL DEFAULT 0,
    "lastPullAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sync_state_pkey" PRIMARY KEY ("userId")
);

-- CreateTable (sync_op_log)
CREATE TABLE "sync_op_log" (
    "clientOpId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_op_log_pkey" PRIMARY KEY ("clientOpId")
);

-- CreateIndex
CREATE INDEX "sync_op_log_userId_createdAt_idx" ON "sync_op_log"("userId", "createdAt");
