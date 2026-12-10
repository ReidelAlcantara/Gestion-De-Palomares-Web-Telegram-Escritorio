// ============================================
// API: /api/copilot/photo — Análisis de foto (P5-3, V5 Fase G)
// ============================================
// POST multipart/form-data { photo } — valoración EDUCATIVA de la foto
// del ejemplar: calidad para la ficha (nitidez, exposición, encuadre,
// resolución) + observación fenotípica derivada de la paleta.
//
// Privacidad (plan §7.4): la imagen NUNCA sale del request (sharp
// local) y NADA de la foto se persiste — el registro de auditoría
// copilot_queries solo anota intención PHOTO (contando la consulta
// contra el límite diario) sin guardar el archivo ni sus métricas.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { requireProFeature } from '@/lib/freemium';
import { analyzePigeonPhoto } from '@/lib/copilot-photo';
import { checkCopilotQuota, recordCopilotQuery } from '@/lib/copilot-quota';

/** Tope de tamaño de foto (mismo del upload de fotos del repo). */
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    // V5 Fase G (plan §7.3): el análisis de foto del copiloto es Pro.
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

    const form = await request.formData().catch(() => null);
    const photo = form?.get('photo');
    if (!(photo instanceof File)) {
      return NextResponse.json({ error: 'Falta la foto (campo «photo»)' }, { status: 400 });
    }
    if (photo.size > MAX_PHOTO_BYTES) {
      return NextResponse.json({ error: 'La foto supera los 8 MB' }, { status: 413 });
    }

    const startedAt = Date.now();
    const buffer = Buffer.from(await photo.arrayBuffer());
    const review = await analyzePigeonPhoto(buffer);

    if (!review) {
      // Consulta fallida: cuenta en la auditoría con su error técnico
      await recordCopilotQuery(userId, 'PHOTO', {
        source: 'APP',
        recordsUsed: 0,
        latencyMs: Date.now() - startedAt,
        status: 'FAILED',
        error: 'analyzePigeonPhoto: formato no legible',
      });
      return NextResponse.json(
        { error: 'No se pudo leer la imagen (formato o archivo corrupto)' },
        { status: 422 }
      );
    }

    await recordCopilotQuery(userId, 'PHOTO', {
      source: 'APP',
      recordsUsed: 1,
      latencyMs: Date.now() - startedAt,
    });

    return NextResponse.json({
      verdict: review.verdict,
      tips: review.tips,
      metrics: review.metrics,
      quota: {
        used: quota.used + 1,
        remaining: Math.max(0, quota.remaining - 1),
      },
    });
  } catch (error) {
    console.error('[API COPILOT PHOTO] Error:', error);
    return NextResponse.json({ error: 'El análisis de foto falló' }, { status: 500 });
  }
}
