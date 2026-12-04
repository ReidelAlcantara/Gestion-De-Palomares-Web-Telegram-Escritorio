-- v4.25.0 (auditoría 4.24.0, N-07 + N-11 — P0 de remediación):
--
-- N-07: reclamo idempotente del período de premiación. La tabla es la
-- única fuente de verdad de "este período ya fue premiado": la fila se
-- inserta DENTRO de la transacción que acredita los puntos, con
-- periodKey UNIQUE — dos POST administrativos simultáneos ya no
-- pueden otorgar puntos duplicados (el segundo choca con el UNIQUE y
-- su transacción se revierte completa).
--
-- N-11: canje único del JWT legacy de la ventana de migración. El hash
-- del token se registra con UNIQUE en la misma transacción que crea
-- la sesión opaca — un JWT legacy solo puede canjearse UNA vez.

-- CreateTable
CREATE TABLE "ranking_award_claims" (
    "id" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "awardedBy" TEXT NOT NULL,
    "awardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "summary" TEXT,

    CONSTRAINT "ranking_award_claims_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ranking_award_claims_periodKey_key" ON "ranking_award_claims"("periodKey");

-- CreateTable
CREATE TABLE "legacy_jwt_redeems" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "redeemedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legacy_jwt_redeems_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "legacy_jwt_redeems_tokenHash_key" ON "legacy_jwt_redeems"("tokenHash");

-- CreateIndex
CREATE INDEX "legacy_jwt_redeems_userId_idx" ON "legacy_jwt_redeems"("userId");
