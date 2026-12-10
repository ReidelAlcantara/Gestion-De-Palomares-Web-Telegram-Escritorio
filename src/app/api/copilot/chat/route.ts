// ============================================
// API: /api/copilot/chat — Asistente conversacional (P5-1, V5 Fase G)
// ============================================
// POST { question } — pregunta en lenguaje natural sobre el palomar
// del usuario, respondida con los DATOS REALES de su cuenta.
//
// Guardas en orden (mismo patrón de las fases E/F):
//   1. 401 sin autenticación válida.
//   2. 402 función Pro (plan §7.3: copiloto IA es del plan Pro).
//   3. 429 cuota diaria agotada (30/día — «límite diario razonable»).
//   4. Zod-equivalente: validaQuestion del motor puro (≤500 chars).
//
// Privacidad (plan §7.4): la pregunta JAMÁS se persiste — copilot
// _queries registra solo intención/canal/latencia/recordsUsed. La
// respuesta es determinista y trazable a agregaciones reales.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireProFeature } from '@/lib/freemium';
import { detectIntent, validateQuestion, INTENT_LABELS } from '@/lib/copilot-engine';
import { answerForIntent } from '@/lib/copilot-aggregate';
import { checkCopilotQuota, recordCopilotQuery } from '@/lib/copilot-quota';

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    // V5 Fase G (plan §7.3): el copiloto IA es función del plan Pro.
    const proDeny = await requireProFeature(userId, 'copilot');
    if (proDeny) return proDeny;

    // Cuota diaria ANTES de gastar la consulta (límite razonable)
    const quota = await checkCopilotQuota(userId);
    if (!quota.allowed) {
      return NextResponse.json(
        {
          error: `Has agotado tus ${quota.used} consultas de hoy. El límite diario se reinicia a medianoche (UTC).`,
          code: 'COPILOT_QUOTA_EXCEEDED',
          used: quota.used,
        },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const validation = validateQuestion(body?.question);
    if (!validation.ok) {
      return NextResponse.json({ error: validation.message }, { status: 400 });
    }

    const startedAt = Date.now();
    const intent = detectIntent(body.question as string);
    const loft = await db.user.findUnique({
      where: { id: userId },
      select: { loftName: true },
    });

    const answer = await answerForIntent(intent, userId, loft?.loftName ?? null);
    const latencyMs = Date.now() - startedAt;

    // Auditoría SIN PII (la pregunta nunca se guarda — plan §7.4)
    await recordCopilotQuery(userId, intent, {
      source: 'APP',
      recordsUsed: answer.recordsUsed,
      latencyMs,
    });

    return NextResponse.json({
      intent,
      intentLabel: INTENT_LABELS[intent],
      text: answer.text,
      latencyMs,
      quota: {
        used: quota.used + 1,
        remaining: Math.max(0, quota.remaining - 1),
      },
    });
  } catch (error) {
    console.error('[API COPILOT CHAT] Error:', error);
    return NextResponse.json({ error: 'El copiloto no pudo responder' }, { status: 500 });
  }
}
