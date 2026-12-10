-- V5 Fase G «Copiloto IA» (P5) — migración aditiva y reversible
-- ============================================
-- 1) Tabla copilot_queries (P5-1): registro de consultas del
--    asistente para AUDITORÍA con retención corta y SIN PII — solo
--    la intención detectada (enum cerrado), el canal, el nº de
--    registros usados y la latencia (aceptación del plan: <4 s).
-- 2) Tabla copilot_insights (P5-2): caché de hallazgos semanales
--    «una vez por palomar, no por usuario conectado» (semana ISO
--    «YYYY-Www», una fila por usuario).
-- 3) Enum NotificationType + COPILOT_INSIGHTS: el informe semanal
--    viaja por el MISMO pipeline del bot (relatedId idempotente
--    `copilot-insights:{userId}:{isoWeek}`).
-- Reversibilidad: DROP de las dos tablas y del valor del enum
-- restaura el esquema 4.32 exacto; NINGÚN modelo v4/v5 previo se
-- toca (adición pura — plan §2.1).

-- CreateTable: registro de consultas del copiloto (P5-1)
-- El enum de intención viaja como TEXT con validación en código
-- (PHOTO entra en la Fase G: el análisis de foto es una consulta más
-- del copiloto a efectos de cuota y auditoría).
CREATE TABLE "copilot_queries" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "intent" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'APP',
    "recordsUsed" INTEGER NOT NULL DEFAULT 0,
    "latencyMs" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'DONE',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copilot_queries_pkey" PRIMARY KEY ("id")
);

-- CreateTable: caché de hallazgos semanales (P5-2)
CREATE TABLE "copilot_insights" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "isoWeek" TEXT NOT NULL,
    "capturesTrend" TEXT NOT NULL,
    "inbreedingAlert" TEXT NOT NULL,
    "withdrawalAlert" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copilot_insights_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: límite diario por usuario + purga de retención
CREATE UNIQUE INDEX "copilot_insights_userId_key" ON "copilot_insights"("userId");
CREATE INDEX "copilot_queries_userId_createdAt_idx" ON "copilot_queries"("userId", "createdAt");
CREATE INDEX "copilot_queries_createdAt_idx" ON "copilot_queries"("createdAt");
CREATE INDEX "copilot_insights_isoWeek_idx" ON "copilot_insights"("isoWeek");

-- AddForeignKey: las consultas y hallazgos mueren con el usuario
ALTER TABLE "copilot_queries" ADD CONSTRAINT "copilot_queries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "copilot_insights" ADD CONSTRAINT "copilot_insights_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterEnum: nuevo tipo de notificación para el informe semanal del
-- copiloto (P5-2). PostgreSQL 12+ permite ADD VALUE dentro de la
-- transacción de migración; Neon ejecuta PG 15+, por lo que el
-- ALTER TYPE es seguro aquí (mismo patrón verificado de las fases C y F).
ALTER TYPE "NotificationType" ADD VALUE 'COPILOT_INSIGHTS';
