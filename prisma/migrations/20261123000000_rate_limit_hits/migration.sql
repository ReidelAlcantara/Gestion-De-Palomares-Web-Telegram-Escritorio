-- Rate limiting persistente (v4.3.3 — P1-14 del informe de auditoría
-- 2026-11-23): el limitador en memoria es por instancia de Vercel, así que
-- N instancias = N presupuestos independientes (bypass trivial). Con esta
-- tabla el conteo de ventanas deslizantes es global para los endpoints
-- sensibles por IP. Las filas viven ~1h (limpieza oportunista en
-- src/lib/rate-limit.ts); sin FK: es un contador, no un dato de negocio.

CREATE TABLE "rate_limit_hits" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rate_limit_hits_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "rate_limit_hits_key_createdAt_idx" ON "rate_limit_hits"("key", "createdAt");
