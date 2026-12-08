// ============================================
// API: /api/genetics/plan — planificador de cruces (V5 Fase B, P1)
// ============================================
// GET ?anchor=<id>&limit=20 — recomienda parejas para el ejemplar
// ancla: evalúa todos los elegibles del sexo opuesto (misma regla de
// /api/pigeons/eligible: ACTIVOS y libres de reproducción en curso),
// calcula el COI esperado de cada camada y las ordena de MENOS a MÁS
// consanguinidad, cada una con su explicación legible.
//
// No bloquea ningún cruce (semántica v4.4.0): orienta la elección.
// Respuesta:
//   { anchorId, anchor: {...}, recommendations: [{ candidate, expectedCoi,
//     riskLevel, explanation, commonAncestors, sameLineage }] }
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { loadPedigreeMap } from '@/lib/genetics-db';
import {
  planCrossings,
  type PlannerCandidate,
} from '@/lib/genetics-planner';
import type { PedigreeMember } from '@/lib/genetics';

const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 20;

// Estados de reproducción activos (misma definición que eligible.ts)
const ACTIVE_BREEDING_STATES = [
  'CROSS_REGISTERED',
  'EGGS_LAID',
  'INCUBATING',
  'CHICKS_BORN',
] as const;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const anchorId = searchParams.get('anchor');
    if (!anchorId) {
      return NextResponse.json(
        { error: 'Falta el ejemplar ancla (?anchor=…)' },
        { status: 400 }
      );
    }
    let limit = Number(searchParams.get('limit') ?? DEFAULT_LIMIT);
    if (!Number.isFinite(limit) || limit <= 0) limit = DEFAULT_LIMIT;
    limit = Math.min(limit, MAX_LIMIT);

    // ancla: existe, es del usuario y no está en tumba
    const anchor = await db.pigeon.findFirst({
      where: { id: anchorId, userId, deletedAt: null },
      select: {
        id: true,
        name: true,
        sex: true,
        lineageName: true,
        eyeColor: true,
        featherPattern: true,
      },
    });
    if (!anchor) {
      return NextResponse.json({ error: 'Ejemplar no encontrado' }, { status: 404 });
    }
    if (anchor.sex !== 'MALE' && anchor.sex !== 'FEMALE') {
      return NextResponse.json(
        { error: 'El ancla necesita sexo determinado (regla de cría: macho+hembra)' },
        { status: 400 }
      );
    }

    // candidatos: SEXO OPUESTO + elegibles (activos, sin cría en curso)
    const wantedSex = anchor.sex === 'MALE' ? 'FEMALE' : 'MALE';
    const activeBreedings = await db.breeding.findMany({
      where: { deletedAt: null, userId, state: { in: [...ACTIVE_BREEDING_STATES] } },
      select: { maleId: true, femaleId: true, fosterMaleId: true, fosterFemaleId: true },
    });
    const unavailable = new Set<string>();
    for (const b of activeBreedings) {
      for (const pid of [b.maleId, b.femaleId, b.fosterMaleId, b.fosterFemaleId]) {
        if (pid) unavailable.add(pid);
      }
    }

    const candidateRows = await db.pigeon.findMany({
      where: {
        deletedAt: null,
        userId,
        status: 'ACTIVE',
        sex: wantedSex,
        id: { notIn: [...unavailable, anchorId] },
      },
      select: {
        id: true,
        name: true,
        sex: true,
        lineageName: true,
        eyeColor: true,
        featherPattern: true,
      },
      orderBy: { name: 'asc' },
    });
    if (candidateRows.length === 0) {
      return NextResponse.json({
        anchorId,
        anchor,
        recommendations: [],
      });
    }

    // Pedigrí conjunto: ancla + todos los candidatos en un solo mapa
    const byId = new Map<string, PedigreeMember>();
    const maps = await Promise.all([
      loadPedigreeMap(anchorId, userId),
      ...candidateRows.map((c) => loadPedigreeMap(c.id, userId)),
    ]);
    for (const m of maps) {
      for (const [k, v] of m) if (!byId.has(k)) byId.set(k, v);
    }

    const result = planCrossings(
      anchor as PlannerCandidate,
      candidateRows as PlannerCandidate[],
      byId
    );

    return NextResponse.json({
      anchorId,
      anchor,
      recommendations: result.recommendations.slice(0, limit),
    });
  } catch (error) {
    console.error('Error planificando cruces:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
