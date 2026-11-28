-- Step-up challenges persistentes (v4.9.0 — PG-09 del informe de auditoría
-- 2026-11-28): los códigos de un solo uso para exportar respaldo y borrar
-- el palomar vivían en un Map POR INSTANCIA serverless (crear en una y
-- verificar en otra fallaba intermitentemente). Tabla compartida con hash
-- del código (nunca en claro), TTL, límite de intentos y consumo atómico.
-- Sin FK a users: los challenges caducan en minutos y se limpian por
-- expiresAt; la integridad referencial no aporta aquí (borrado de usuario
-- → el challenge queda huérfano e inofensivo hasta la limpieza).

CREATE TABLE "step_up_challenges" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),

    CONSTRAINT "step_up_challenges_pkey" PRIMARY KEY ("id")
);

-- Un challenge vivo por usuario y propósito (el nuevo pisa al viejo)
CREATE UNIQUE INDEX "step_up_challenges_userId_purpose_key" ON "step_up_challenges"("userId", "purpose");

-- Limpieza oportunista de expirados
CREATE INDEX "step_up_challenges_expiresAt_idx" ON "step_up_challenges"("expiresAt");
