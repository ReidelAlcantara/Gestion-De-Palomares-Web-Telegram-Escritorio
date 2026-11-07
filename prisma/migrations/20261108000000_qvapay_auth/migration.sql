-- QvaPay mini-app: auth propia + monetización (v5.0, Fase 1 del plan
-- docs/plan-qvapay-miniapps.md §6).
--
-- 1) users.telegramId pasa a NULLABLE: las cuentas creadas vía la
--    mini-app QvaPay (login requestLogin + init_data firmado) no
--    tienen identidad Telegram. Las cuentas Telegram existentes lo
--    conservan como dato histórico (ventana de migración v5.0→v5.1).
--    Postgres permite múltiples NULLs en un UNIQUE: conviven cuentas
--    Telegram, Google (tag "google-{sub}") y QvaPay (telegramId null).
-- 2) users.qvaPayUuid (UNIQUE) + users.qvaPayUsername: identidad del
--    scope profile de QvaPay. El uuid es estable (nunca cambia); el
--    username es solo display.
-- 3) LicenseType.QVAPAY: licencias pagadas con factura QvaPay
--    (create_invoice + webhook firmado). Idempotencia por
--    qvapay_charge:<transaction_uuid> en licenses.notes (patrón Stars).
-- 4) Tabla qvapay_link_codes: patrón de vinculación web por código
--    (flujo C §5.2, Fase 5): 6 caracteres A-Z2-9, 10 min de vida,
--    canje atómico (consumedAt) anti-replay. Sin FK a users: el código
--    es efímero; userId queda como auditoría del canje.
--
-- Nota: ALTER TYPE ... ADD VALUE es seguro en transacción desde
-- PostgreSQL 12 (Neon ejecuta PG16+); el nuevo valor no se usa en
-- esta misma migración.

-- 1) telegramId nullable
ALTER TABLE "users" ALTER COLUMN "telegramId" DROP NOT NULL;

-- 2) identidad QvaPay
ALTER TABLE "users" ADD COLUMN "qvaPayUuid" TEXT;
ALTER TABLE "users" ADD COLUMN "qvaPayUsername" TEXT;

-- Índice único explícito (equivalente al @unique del schema Prisma)
CREATE UNIQUE INDEX "users_qvaPayUuid_key" ON "users"("qvaPayUuid");

-- 3) nuevo tipo de licencia
ALTER TYPE "LicenseType" ADD VALUE 'QVAPAY';

-- 4) códigos de vinculación web
CREATE TABLE "qvapay_link_codes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),

    CONSTRAINT "qvapay_link_codes_pkey" PRIMARY KEY ("id")
);

-- Índice único explícito (equivalente al @unique del schema Prisma)
CREATE UNIQUE INDEX "qvapay_link_codes_code_key" ON "qvapay_link_codes"("code");

-- Limpieza de códigos caducados (cron/scan barato)
CREATE INDEX "qvapay_link_codes_expiresAt_idx" ON "qvapay_link_codes"("expiresAt");
