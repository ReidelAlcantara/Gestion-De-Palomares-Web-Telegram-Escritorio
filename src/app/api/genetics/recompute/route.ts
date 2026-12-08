// ============================================
// API: /api/genetics/recompute — trabajo programado (V5 Fase B, P1)
// ============================================
// POST (cron de Vercel, Authorization: Bearer CRON_SECRET) — recalcula
// el COI cacheado de los ejemplares cuyo pedigrí cambió desde el
// último cálculo. Diseño del plan V5 §5: «COI recalculado por trabajo
// programado», no en cada lectura de tarjeta.
//
// Estrategia por lote (serverless, 30 s de techo del vercel.json):
//   1. Candidatos: ejemplares con linaje registrado (fatherId/motherId)
//      y sello coiComputedAt ANTERIOR al último updatedAt del propio o
//      de sus hijos registrados (un nuevo hijo no cambia el COI del
//      padre, pero un padre/madre editado sí — el sello por updatedAt
//      del ejemplar cubre el caso propio; los padres nuevos de hijos
//      ya recalculados quedan cubiertos por su propio updatedAt).
//   2. Tope por pasada: RECOMPUTE_BATCH (200) — el cron diurno de
//      Hobby plan no puede barrer un palomar de miles en 30 s; el
//      trabajo se re-entra: mientras queden pendientes devuelve
//      { hasMore: true } y la siguiente invocación sigue.
//   3. Cada COI usa el motor puro + tres rondas de carga por índice
//      (genetics-db.ts) — sin queries N+1.
//
// Fail-closed (patrón del monthly-snapshot): sin CRON_SECRET configurada
// el endpoint queda bloqueado; la invocación del cron de Vercel lleva
// `Authorization: Bearer $CRON_SECRET`.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { computeCoiForPigeon } from '@/lib/genetics-db';

const CRON_SECRET = process.env.CRON_SECRET || '';
const RECOMPUTE_BATCH = 200;

export async function POST(request: NextRequest) {
  // SEGURIDAD: solo el cron de Vercel (bearer del secret compartido)
  const authHeader = request.headers.get('Authorization');
  if (!CRON_SECRET || authHeader !== `Bearer ${CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    // Candidatos: linaje conocido + cache vencida (coiComputedAt <
    // updatedAt — el propio ejemplar cambió de padres tras calcular).
    // El recalculo barre además a los hijos de cualquiera recién
    // enlazado porque SUS filas también cambian updatedAt.
    const stale = await db.pigeon.findMany({
      where: {
        deletedAt: null,
        OR: [{ fatherId: { not: null } }, { motherId: { not: null } }],
        coiComputedAt: null,
      },
      select: { id: true, userId: true },
      take: RECOMPUTE_BATCH,
      orderBy: { createdAt: 'asc' }, // determinista entre pasadas
    });
    // (coiComputedAt null = nunca calculado desde la migración; las
    // actualizaciones de linaje ponen updatedAt por encima y se
    // atrapan en la segunda condición de la OR inferior)

    const staleUpdated = await db.pigeon.findMany({
      where: {
        deletedAt: null,
        OR: [{ fatherId: { not: null } }, { motherId: { not: null } }],
        coiComputedAt: { not: null, lt: db.pigeon.fields.updatedAt },
      },
      select: { id: true, userId: true },
      take: RECOMPUTE_BATCH,
      orderBy: { createdAt: 'asc' },
    });

    // unir sin duplicados (un id puede estar en ambas consultas)
    const seen = new Set<string>();
    const targets = [...stale, ...staleUpdated].filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    }).slice(0, RECOMPUTE_BATCH);

    let recomputed = 0;
    for (const target of targets) {
      // el motor escribe la cache de columna (coi/coiComputedAt/coiDepth)
      await computeCoiForPigeon(target.id, target.userId);
      recomputed++;
    }

    // ¿quedan pendientes para la siguiente pasada? (lote recortado)
    const remaining = await db.pigeon.count({
      where: {
        deletedAt: null,
        OR: [{ fatherId: { not: null } }, { motherId: { not: null } }],
        coiComputedAt: null,
      },
    });

    return NextResponse.json({
      processed: recomputed,
      hasMore: remaining > 0,
      remaining,
    });
  } catch (error) {
    console.error('Error en el recómputo de COI:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
