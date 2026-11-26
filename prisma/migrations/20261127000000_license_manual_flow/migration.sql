-- ============================================
-- v4.5.0 — Flujo de activación manual end-to-end contra el bot
-- ============================================
-- Antes: la solicitud manual notificaba al admin con users.telegramId.
-- Para cuentas con identidad QvaPay o email (users.telegramId = NULL,
-- nullable desde 20261108000000_qvapay_auth) la notificación llegaba
-- "Telegram ID: null" y el comando sugerido era "/activar null" —
-- imposible de aprobar. El bot tampoco enviaba la tarjeta bancaria
-- ni procesaba las capturas de pago.
--
-- Ahora:
--   requestCode        — código corto (LQ-XXXXX) que identifica la
--                        solicitud en /activar, /rechazar y /solicitudes.
--   contactTelegramId  — chat de Telegram de contacto (firmado por la
--                        initData del canal), aunque la identidad de la
--                        app sea QvaPay o email.
--   priceCup           — equivalencia CUP fijada al momento de solicitar.
--   proofFileId        — file_id de la captura de pago enviada al bot.
--   proofReceivedAt    — momento de recepción de la captura.
--
-- Todos los campos son opcionales: las solicitudes existentes y las
-- creadas fuera del canal Telegram siguen válidas sin cambios.
-- ============================================

-- 1) Código corto de la solicitud (comandos del bot)
ALTER TABLE "license_requests" ADD COLUMN "requestCode" TEXT;

-- 2) Chat de Telegram de contacto (canal del bot, independiente de la identidad)
ALTER TABLE "license_requests" ADD COLUMN "contactTelegramId" TEXT;

-- 3) Equivalencia CUP fijada al solicitar
ALTER TABLE "license_requests" ADD COLUMN "priceCup" INTEGER;

-- 4) Captura de pago (file_id de Telegram + momento)
ALTER TABLE "license_requests" ADD COLUMN "proofFileId" TEXT;
ALTER TABLE "license_requests" ADD COLUMN "proofReceivedAt" TIMESTAMP(3);

-- 5) Índices: unicidad del código + búsqueda por canal de contacto
CREATE UNIQUE INDEX "license_requests_requestCode_key" ON "license_requests"("requestCode");
CREATE INDEX "license_requests_contactTelegramId_idx" ON "license_requests"("contactTelegramId");
