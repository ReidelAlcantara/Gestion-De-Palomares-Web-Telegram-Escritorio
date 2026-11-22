// ============================================
// API: /api/settings/test-notification
// ============================================
// POST - Encola una notificación GENERAL inmediata para el usuario
// autenticado. Se usa desde Configuración → Sistema → Notificaciones
// («Enviar notificación de prueba») para verificar de punta a punta
// el canal de avisos: feed de la campana + entrega Telegram vía el
// cron de /api/notifications/process-pending (ciclo de 15 min).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { sendGeneralNotification } from '@/lib/notifications';
import { requireActiveLicense } from '@/lib/license-guard';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Guard de licencia: como cualquier otra escritura del usuario
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    // Rate limit: máx. 3 pruebas por hora (no spamear el chat)
    const rl = checkRateLimit(`test-notif:${userId}`, 3, 60 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Demasiadas pruebas. Espera ${Math.ceil((rl.retryAfter || 60) / 60)} min.` },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter || 60) } }
      );
    }

    // El usuario existe (el guard ya validó la sesión contra la BD)
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { loftName: true, username: true },
    });
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    await sendGeneralNotification(
      userId,
      '🔔 Notificación de prueba',
      `Canal de avisos funcionando — ${user.loftName || user.username}, tus avisos de cría, salud y capturas llegarán bien aquí.`
    );

    return NextResponse.json({
      success: true,
      message: 'Notificación de prueba encolada — llega a la campana (y a Telegram si está vinculado) en el próximo ciclo.',
    });
  } catch (error) {
    console.error('Error al enviar notificación de prueba:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
