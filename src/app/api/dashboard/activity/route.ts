// ============================================
// API: /api/dashboard/activity - Actividad real del palomar
// ============================================
// GET ?limit=N (default 8, máx 50) - Feed cronológico con los últimos
// eventos REALES del usuario, consultando las 5 entidades del negocio:
//
//   - Palomas registradas        (pigeons.createdAt)
//   - Cambios de estado de cría  (breedings.updatedAt — el evento ES
//     el último cambio de estado: cruce, huevos, incubación, nacimiento)
//   - Tratamientos iniciados     (treatments.createdAt)
//   - Capturas registradas       (captures.createdAt)
//   - Compras/ventas             (transactions.createdAt)
//
// Cada ítem: { id, kind, text, at, screen, itemId }. El merge se
// ordena por fecha desc y se recorta a limit.
//
// v4.3.0: sustituye el feed mock del DashboardScreen, que fabricaba
// "actividad" con timestamps falsos ("Hace poco"/"Hoy") a partir de
// 2 requests (pigeons+captures) — 3 llamadas por visita para mostrar
// 3 ítems inventados. Ahora: 1 llamada, datos reales.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { checkReportRateLimit, reportQuotaResponse } from '@/lib/rate-limit';

/** Texto del evento de cría según el estado (male × female). */
function breedingText(state: string, male: string, female: string): string {
  const pair = `${male} × ${female}`;
  switch (state) {
    case 'CROSS_REGISTERED': return `Cruce registrado: ${pair}`;
    case 'EGGS_LAID': return `Huevos puestos: ${pair}`;
    case 'INCUBATING': return `Incubando: ${pair}`;
    case 'CHICKS_BORN': return `Pichones nacidos: ${pair}`;
    case 'COMPLETED': return `Cría completada: ${pair}`;
    case 'FAILED': return `Cría fallida: ${pair}`;
    default: return `Cría: ${pair}`;
  }
}

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Fase 3 (ítem 8): cuota por usuario antes del merge de 5 entidades
    const quota = await checkReportRateLimit(userId, 'dashboard-activity');
    if (!quota.allowed) {
      return reportQuotaResponse(quota.retryAfter);
    }

    // ?limit validado (default 8, 1-50) — mismo patrón de paginación
    // de /api/pigeons (sprint 2): jamás confiar en el query crudo.
    const { searchParams } = new URL(request.url);
    const rawLimit = searchParams.get('limit');
    let limit = 8;
    if (rawLimit !== null) {
      const parsed = Number(rawLimit);
      if (!Number.isInteger(parsed) || parsed < 1) {
        return NextResponse.json(
          { error: 'Parámetro limit inválido: debe ser un entero >= 1' },
          { status: 400 }
        );
      }
      limit = Math.min(parsed, 50);
    }

    // Consultas por entidad (toman `limit` cada una: tras el merge
    // global no puede faltar ninguno de los N más recientes).
    // Todas respetan las tumbas del sync (deletedAt: null).
    const [pigeons, breedings, treatments, captures, transactions] =
      await Promise.all([
        db.pigeon.findMany({
          where: { userId, deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: limit,
          select: { id: true, name: true, createdAt: true },
        }),
        db.breeding.findMany({
          where: { userId, deletedAt: null },
          orderBy: { updatedAt: 'desc' },
          take: limit,
          select: {
            id: true,
            state: true,
            updatedAt: true,
            male: { select: { name: true } },
            female: { select: { name: true } },
          },
        }),
        db.treatment.findMany({
          where: { userId, deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: limit,
          select: { id: true, disease: true, createdAt: true },
        }),
        db.capture.findMany({
          where: { userId, deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: limit,
          select: { id: true, capturedName: true, createdAt: true },
        }),
        db.transaction.findMany({
          where: { userId, deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: limit,
          select: {
            id: true,
            type: true,
            pigeonName: true,
            articleName: true,
            createdAt: true,
            pigeon: { select: { name: true } },
          },
        }),
      ]);

    // Unificar al formato del feed y ordenar por fecha (desc).
    const items = [
      ...pigeons.map((p) => ({
        id: `pigeon:${p.id}`,
        kind: 'pigeon' as const,
        text: `Paloma registrada: ${p.name}`,
        at: p.createdAt,
        screen: 'mi-palomar-profile',
        itemId: p.id,
      })),
      ...breedings.map((b) => ({
        id: `breeding:${b.id}`,
        kind: 'breeding' as const,
        text: breedingText(b.state, b.male?.name ?? '?', b.female?.name ?? '?'),
        at: b.updatedAt,
        screen: 'reproduccion-detail',
        itemId: b.id,
      })),
      ...treatments.map((t) => ({
        id: `treatment:${t.id}`,
        kind: 'treatment' as const,
        text: `Tratamiento iniciado: ${t.disease}`,
        at: t.createdAt,
        screen: 'tratamientos-detail',
        itemId: t.id,
      })),
      ...captures.map((c) => ({
        id: `capture:${c.id}`,
        kind: 'capture' as const,
        text: `Captura: ${c.capturedName}`,
        at: c.createdAt,
        screen: 'capturas-detail',
        itemId: c.id,
      })),
      ...transactions.map((t) => ({
        id: `transaction:${t.id}`,
        kind: 'transaction' as const,
        // Venta de paloma registrada → relation; compra → pigeonName;
        // artículo → articleName
        text: `${t.type === 'SALE' ? 'Venta' : 'Compra'}: ${t.pigeon?.name || t.pigeonName || t.articleName || 'ítem'}`,
        at: t.createdAt,
        screen: 'compra-venta',
        itemId: t.id,
      })),
    ];

    items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

    return NextResponse.json(items.slice(0, limit));
  } catch (error) {
    console.error('Error al obtener actividad:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al obtener la actividad' },
      { status: 500 }
    );
  }
}
