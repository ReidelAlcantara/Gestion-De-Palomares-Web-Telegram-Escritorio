-- v4.6.0 — Autenticación EXCLUSIVA por plataforma (directriz del dueño):
--   · Web / PWA / APK: Telegram (nuevo flujo por bot) o Google (Gmail)
--   · Mini-app de Telegram: SOLO Telegram
--   · Mini-app de QvaPay: SOLO QvaPay
--
-- 1) Tabla telegram_link_codes: login web/APK con identidad Telegram,
--    patrón WhatsApp Web (6 chars A-Z2-9, 10 min, canje atómico).
--    La confirmación la hace el BOT (callback «✅ Conceder acceso»),
--    que ya verifica al usuario por su telegramId real.
-- 2) DROP qvapay_link_codes: el login de la web/APK con QvaPay se
--    RETIRA (la web ya no ofrece QvaPay como método de acceso —
--    QvaPay autentica únicamente dentro de su mini-app). Las rutas
--    /api/auth/qvapay-link/* se eliminan en esta misma versión.

-- 1) Tabla de códigos de login web por Telegram
CREATE TABLE "telegram_link_codes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "userId" TEXT,
    "telegramId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),

    CONSTRAINT "telegram_link_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "telegram_link_codes_code_key" ON "telegram_link_codes"("code");
CREATE INDEX "telegram_link_codes_expiresAt_idx" ON "telegram_link_codes"("expiresAt");

-- 2) Retiro del login web por QvaPay (códigos efímeros, sin datos
--    de usuario: el DROP no pierde nada persistente)
DROP TABLE IF EXISTS "qvapay_link_codes";
