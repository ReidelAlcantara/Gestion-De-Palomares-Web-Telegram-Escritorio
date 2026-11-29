-- Sesiones propias opacas (plan fase 1 — PG-05/PG-06/PG-10 del informe de
-- remediación v4.9.0 §5.1; docs/plan-fase1-sesiones.md).
--
-- Una credencial opaca rotatoria (32 bytes base64url, sin puntos) con dos
-- transportes: cookie '__Host-palomagest-session' HttpOnly (web/PWA/QvaPay)
-- y Bearer en almacenamiento seguro de la APK. La tabla guarda SOLO el hash
-- SHA-256 del token como PK (nunca el token en claro), con:
--   - TTL deslizante (expiresAt, 7 d renovados en cada uso) y tope absoluto
--     (absoluteExpiresAt, createdAt + 30 d)
--   - familia de rotación (familyId): cada login abre familia nueva; el
--     replay de un token retirado (replacedById != null) revoca la familia
--     completa (detección de robo)
--   - revocación por fila (revokedAt): logout, revoke-tokens (doble defensa
--     junto al bump de tokenVersion) y replay
-- FK a users con ON DELETE RESTRICT: un usuario con sesiones no se borra en
-- cascada silenciosa (no hay flujo de borrado hoy; si lo hubiera, debe
-- revocar sesiones explícitamente primero).
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "deviceLabel" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "absoluteExpiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "replacedById" TEXT,
    "retiredAt" TIMESTAMP(3),

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sessions_userId_idx" ON "sessions"("userId");

-- CreateIndex
CREATE INDEX "sessions_familyId_idx" ON "sessions"("familyId");

-- CreateIndex
CREATE INDEX "sessions_absoluteExpiresAt_idx" ON "sessions"("absoluteExpiresAt");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
