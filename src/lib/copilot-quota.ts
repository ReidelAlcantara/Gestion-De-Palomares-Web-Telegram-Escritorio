// ============================================
// COPILOTO IA — CUOTA DIARIA (V5 Fase G, plan V5 §7.3)
// ============================================
// «El copiloto con límite diario razonable» del plan Pro: el
// registro copilot_queries YA cuenta cada consulta — la cuota reutiliza
// ese conteo real (cero tablas nuevas) con el MISMO patrón del
// rate-limit por usuario del repo (dbCheckRateLimit). Ventana natural
// de CALENDARIO (desde las 00:00 local del servidor), no rodante:
// el criador entiende «x consultas al día».
// ============================================

import { db } from '@/lib/db';
import type { CopilotIntent } from '@/generated/prisma/client';

/** Consultas al copiloto por día (plan Pro: «límite diario razonable»). */
export const COPILOT_DAILY_LIMIT = 30;

/** Resultado del chequeo de cuota. */
export interface CopilotQuotaResult {
  allowed: boolean;
  used: number;
  remaining: number;
}

/** 00:00 UTC del día en curso (ventana de calendario). */
export function startOfUTCDay(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Consulta la cuota del día SIN consumirla (para informar en la UI
 * antes de gastar una pregunta). Puro-DB: cuenta copilot_queries
 * desde las 00:00 UTC de hoy.
 */
export async function checkCopilotQuota(userId: string, now = new Date()): Promise<CopilotQuotaResult> {
  const used = await db.copilotQuery.count({
    where: { userId, createdAt: { gte: startOfUTCDay(now) } },
  });
  return {
    allowed: used < COPILOT_DAILY_LIMIT,
    used,
    remaining: Math.max(0, COPILOT_DAILY_LIMIT - used),
  };
}

/**
 * Registra UNA consulta consumida (intención + latencia + canal) —
 * se llama DESPUÉS de responder exitosamente (la cuota se gasta al
 * preguntar, el registro solo materializa lo consumido). Sin PII:
 * nunca la pregunta, solo la intención detectada.
 */
export async function recordCopilotQuery(
  userId: string,
  intent: CopilotIntent,
  opts: { source: 'APP' | 'BOT'; recordsUsed: number; latencyMs: number; status?: 'DONE' | 'FAILED'; error?: string }
): Promise<void> {
  await db.copilotQuery.create({
    data: {
      userId,
      intent,
      source: opts.source,
      recordsUsed: opts.recordsUsed,
      latencyMs: opts.latencyMs,
      status: opts.status ?? 'DONE',
      ...(opts.error ? { error: opts.error } : {}),
    },
  });
}
