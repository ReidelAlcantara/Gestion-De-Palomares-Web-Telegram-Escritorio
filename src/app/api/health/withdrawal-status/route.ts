// ============================================
// API: /api/health/withdrawal-status — Estado de retirada por ejemplar
// (P2-2, V5 Fase C)
// ============================================
// GET ?pigeonIds=a,b,c — por cada ejemplar: ¿está en ventana de
// retirada HOY?, hasta cuándo, con qué medicamento/enfermedad y días
// restantes. Es el «aviso al inscribir» del plan V5: la UI lo consulta
// desde el perfil y las futuras inscripciones (Fase D/E) lo usan como
// la cara amable de la compuerta assertNoWithdrawal.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { withdrawalStatusForPigeonsDefensive } from '@/lib/withdrawal';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }

    const { searchParams } = new URL(request.url);
    const raw = searchParams.get('pigeonIds') ?? '';
    // Saneo: ids separados por coma; límite de lote defensivo (la UI pide
    // por palomar, pero el endpoint no confía en el tamaño del input).
    const pigeonIds = [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))].slice(
      0,
      200,
    );
    if (pigeonIds.length === 0) {
      return NextResponse.json(
        { error: 'Indica al menos un identificador de paloma (pigeonIds)' },
        { status: 400 },
      );
    }

    // Los ejemplares deben pertenecer al usuario (filtro de lectura:
    // no devolvemos retirada de palomas ajenas ni error de existencia).
    const owned = await db.pigeon.findMany({
      where: { id: { in: pigeonIds }, userId },
      select: { id: true, name: true },
    });
    const ownedIds = owned.map((p) => p.id);
    if (ownedIds.length === 0) {
      return NextResponse.json({ error: 'Sin ejemplares propios en la consulta' }, { status: 404 });
    }

    // Estado defensivo: recalcula en memoria la ventana de tratamientos
    // antiguos (v4) que no tienen withdrawalUntil persistido.
    const statusMap = await withdrawalStatusForPigeonsDefensive(userId, ownedIds, new Date());
    const results = ownedIds.map((id) => {
      const s = statusMap.get(id)!;
      return {
        pigeonId: id,
        inWithdrawal: s.inWithdrawal,
        until: s.until ? s.until.toISOString() : null,
        daysRemaining: s.daysRemaining,
        medication: s.medication,
        disease: s.disease,
      };
    });

    return NextResponse.json(results);
  } catch (error) {
    console.error('Error al consultar el estado de retirada:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al consultar la retirada' },
      { status: 500 },
    );
  }
}
