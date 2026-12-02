// ============================================
// TESTS: Cuotas a reportes costosos (Fase 3, ítem 8 de la auditoría §7)
// ============================================
// Contrato de REPORT_RATE_LIMITS + conteo exacto del tope en la vía de
// degradación a memoria (misma semántica que PG-14: BD no accesible →
// limitador en memoria por instancia; en producción el tope es el
// contador persistido, exacto entre instancias).
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';

// db "rota" ($transaction ausente): dbCheckRateLimit degrada a memoria —
// así se prueba el CONTEO EXACTO del tope sin tocar Prisma.
vi.mock('@/lib/db', () => ({ db: {} }));

import {
  REPORT_RATE_LIMITS,
  checkReportRateLimit,
  reportQuotaResponse,
} from '@/lib/rate-limit';

describe('REPORT_RATE_LIMITS — contrato de la fase 3 (ítem 8)', () => {
  it('presupuestos por reporte (10 min de ventana en todos)', () => {
    expect(REPORT_RATE_LIMITS).toEqual({
      statistics: { max: 30, windowMs: 10 * 60 * 1000 },
      'dashboard-stats': { max: 60, windowMs: 10 * 60 * 1000 },
      'dashboard-activity': { max: 120, windowMs: 10 * 60 * 1000 },
      'transactions-summary': { max: 60, windowMs: 10 * 60 * 1000 },
      'admin-stats': { max: 30, windowMs: 10 * 60 * 1000 },
    });
  });
});

describe('checkReportRateLimit — tope exacto (vía degradada a memoria)', () => {
  it('statistics: 30 permitidas, la 31.ª bloqueada con retryAfter de la ventana', async () => {
    const user = 'quota-stats-user';
    for (let i = 0; i < 30; i++) {
      const r = await checkReportRateLimit(user, 'statistics');
      expect(r.allowed).toBe(true);
    }
    const blocked = await checkReportRateLimit(user, 'statistics');
    expect(blocked.allowed).toBe(false);
    // Ventana completa en ms → retryAfter en segundos
    expect(blocked.retryAfter).toBe(600);
    expect(blocked.remaining).toBe(0);
  });

  it('el tope es por (kind, userId): otra ruta u otro usuario NO se bloquean', async () => {
    const user = 'quota-kind-user';
    // Agotar statistics para este usuario
    for (let i = 0; i < 30; i++) {
      await checkReportRateLimit(user, 'statistics');
    }
    expect((await checkReportRateLimit(user, 'statistics')).allowed).toBe(false);
    // Otra ruta (dashboard-stats, tope distinto): sigue permitida
    expect((await checkReportRateLimit(user, 'dashboard-stats')).allowed).toBe(true);
    // Otro usuario: sigue permitido
    expect((await checkReportRateLimit('quota-otro-usuario', 'statistics')).allowed).toBe(true);
  });
});

describe('reportQuotaResponse — respuesta 429 estándar', () => {
  it('429 con Retry-After y mensaje legible', () => {
    const res = reportQuotaResponse(42);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('42');
  });

  it('sin retryAfter usa el mínimo (1 s) y redondea hacia arriba', () => {
    expect(reportQuotaResponse().headers.get('Retry-After')).toBe('60');
    expect(reportQuotaResponse(0.2).headers.get('Retry-After')).toBe('1');
  });

  it('incluye el error en el cuerpo', async () => {
    const body = await reportQuotaResponse(10).json();
    expect(String(body.error)).toContain('límite');
  });
});
