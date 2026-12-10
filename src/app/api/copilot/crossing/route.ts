// ============================================
// API: /api/copilot/crossing — Cruce explicado (P5-4, V5 Fase G)
// ============================================
// GET ?pigeon=<id> — recomendación de pareja CON JUSTIFICACIÓN para el
// ejemplar dado: reutiliza el motor de la Fase B (planCrossings con
// COI, linaje y explicación legible) y lo VISTE como copiloto: la
// top-3 de parejas recomendadas con su texto, más una SINOPSIS en
// lenguaje natural («qué conviene mirar al elegir pareja para X»).
//
// «Recomendación de pareja con justificación (COI, linaje, historial)
// integrada al planificador P1-3» — mismo motor, nueva superficie.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireProFeature } from '@/lib/freemium';
import { checkCopilotQuota } from '@/lib/copilot-quota';
import { loadPedigreeMap } from '@/lib/genetics-db';
import { planCrossings, type PlannerCandidate } from '@/lib/genetics-planner';
import type { PedigreeMember } from '@/lib/genetics';

const TOP_N = 3;
const ACTIVE_BREEDING_STATES = ['CROSS_REGISTERED', 'EGGS_LAID', 'INCUBATING', 'CHICKS_BORN'] as const;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    // V5 Fase G (plan §7.3): el cruce explicado del copiloto es Pro.
    const proDeny = await requireProFeature(userId, 'copilot');
    if (proDeny) return proDeny;

    const quota = await checkCopilotQuota(userId);
    if (!quota.allowed) {
      return NextResponse.json(
        {
          error: `Has agotado tus ${quota.used} consultas de hoy. El límite diario se reinicia a medianoche (UTC).`,
          code: 'COPILOT_QUOTA_EXCEEDED',
        },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(request.url);
    const pigeonId = searchParams.get('pigeon');
    if (!pigeonId) {
      return NextResponse.json({ error: 'Falta el ejemplar (?pigeon=…)' }, { status: 400 });
    }

    // Ancla: del usuario, activa, sexo determinado (misma regla del
    // planificador de la Fase B — macho+hembra, regla de cría absoluta)
    const anchor = await db.pigeon.findFirst({
      where: { id: pigeonId, userId, deletedAt: null, status: 'ACTIVE' },
      select: { id: true, name: true, sex: true, lineageName: true, eyeColor: true, featherPattern: true },
    });
    if (!anchor) {
      return NextResponse.json({ error: 'Ejemplar no encontrado o no activo' }, { status: 404 });
    }
    if (anchor.sex !== 'MALE' && anchor.sex !== 'FEMALE') {
      return NextResponse.json(
        { error: 'El ejemplar necesita sexo determinado (regla de cría: macho+hembra)' },
        { status: 400 }
      );
    }

    // Elegibles del sexo opuesto (misma definición de eligible.ts)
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
    const candidates = await db.pigeon.findMany({
      where: { deletedAt: null, userId, status: 'ACTIVE', sex: wantedSex, id: { notIn: [...unavailable, anchor.id] } },
      select: { id: true, name: true, sex: true, lineageName: true, eyeColor: true, featherPattern: true },
      orderBy: { name: 'asc' },
    });

    if (candidates.length === 0) {
      return NextResponse.json({
        pigeon: { id: anchor.id, name: anchor.name },
        text: `No hay parejas elegibles para ${anchor.name} ahora mismo (ninguna ${wantedSex === 'FEMALE' ? 'hembra' : 'macho'} activa y libre de cría en curso). Cuando cambie el estado del palomar, vuelve a preguntarme.`,
        recommendations: [],
      });
    }

    // Pedigrí conjunto (ancla + candidatos — mismo flujo del planner)
    const byId = new Map<string, PedigreeMember>();
    const maps = await Promise.all([
      loadPedigreeMap(anchor.id, userId),
      ...candidates.map(c => loadPedigreeMap(c.id, userId)),
    ]);
    for (const m of maps) {
      for (const [k, v] of m) {
        if (!byId.has(k)) byId.set(k, v);
      }
    }

    // Motor puro de la Fase B: COI + linaje + explicación por pareja
    const plan = planCrossings(
      anchor as PlannerCandidate,
      candidates as PlannerCandidate[],
      byId
    );

    // Sinopsis del copiloto: qué conviene mirar al elegir
    const best = plan.recommendations[0];
    const worst = plan.recommendations[plan.recommendations.length - 1];
    const synopsisLines = [
      `🧬 Cruce explicado para ${anchor.name}: evalué ${plan.recommendations.length} pareja(s) elegibles y las ordené de MENOS a MÁS consanguinidad.`,
      best
        ? `· La mejor opción ahora: ${best.candidate.name} — ${best.explanation}`
        : null,
      plan.recommendations.length > 1 && worst
        ? `· Al otro extremo: ${worst.candidate.name} (${(worst.expectedCoi * 100).toFixed(2)} % COI) — utilízala solo con un objetivo de línea claro.`
        : null,
      '· El COI es una herramienta para decidir, no un veredicto: la elección de la pareja sigue siendo tuya (regla del planificador).',
    ].filter(Boolean);

    return NextResponse.json({
      pigeon: { id: anchor.id, name: anchor.name },
      text: synopsisLines.join('\n'),
      recommendations: plan.recommendations.slice(0, TOP_N).map(r => ({
        candidateName: r.candidate.name,
        expectedCoi: r.expectedCoi,
        riskLevel: r.riskLevel,
        explanation: r.explanation,
      })),
    });
  } catch (error) {
    console.error('[API COPILOT CROSSING] Error:', error);
    return NextResponse.json({ error: 'El cruce explicado falló' }, { status: 500 });
  }
}
