// ============================================
// API: /api/admin/broadcast - Mensaje global (Panel Admin)
// ============================================
// POST - Encola una notificación GENERAL para TODOS los usuarios
// del ecosistema (o solo para los premium si segment=premium).
// Llega a la campana de cada usuario y, si tienen cuenta Telegram
// vinculada, al chat del bot en el próximo ciclo del cron
// (/api/notifications/process-pending).
//
// Uso: novedades de versión, avisos de mantenimiento, competición
// destacada… comunicación oficial del dueño a su comunidad.
//
// Solo accesible si el usuario es el administrador.
// Rate limit: máx. 3 envíos por hora (protege a la comunidad del
// spam y protege la BD de inserts masivos accidentales).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId, isAdminUser } from '@/lib/auth';
import { sendGeneralNotification } from '@/lib/notifications';
import { checkRateLimit } from '@/lib/rate-limit';

const MIN_LEN = 10;
const MAX_LEN = 1000;
const RATE_MAX = 3;
const RATE_WINDOW_MS = 60 * 60 * 1000;

export async function POST(request: NextRequest) {
  try {
    // 1. Sesión + permisos
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    if (!(await isAdminUser(userId))) {
      return NextResponse.json({ error: 'Forbidden. Solo administrador.' }, { status: 403 });
    }

    // 2. Rate limit: 3/hora — un broadcast masivo no es un canal de chat
    const rl = checkRateLimit(`admin-broadcast:${userId}`, RATE_MAX, RATE_WINDOW_MS);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Demasiados envíos globales. Espera ${Math.ceil((rl.retryAfter || 60) / 60)} min.` },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter || 60) } }
      );
    }

    // 3. Body: título + mensaje + segmento
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Cuerpo inválido.' }, { status: 400 });
    }
    const { title, message, segment } = (body || {}) as {
      title?: unknown;
      message?: unknown;
      segment?: unknown;
    };

    if (typeof title !== 'string' || !title.trim()) {
      return NextResponse.json({ error: 'El título es requerido.' }, { status: 400 });
    }
    if (typeof message !== 'string' || message.trim().length < MIN_LEN) {
      return NextResponse.json(
        { error: `El mensaje debe tener al menos ${MIN_LEN} caracteres.` },
        { status: 400 }
      );
    }
    if (message.length > MAX_LEN) {
      return NextResponse.json({ error: `El mensaje no puede pasar de ${MAX_LEN} caracteres.` }, { status: 400 });
    }
    const seg = segment === 'premium' ? 'premium' : 'all';

    // 4. Destinatarios: todos, o solo usuarios con licencia activa
    let recipients: string[];
    if (seg === 'premium') {
      const now = new Date();
      const rows = await db.license.findMany({
        where: { isActive: true, expiresAt: { gte: now }, userId: { not: null } },
        select: { userId: true },
        distinct: ['userId'],
      });
      recipients = rows.map((r) => r.userId).filter((id): id is string => id !== null);
    } else {
      recipients = await db.user.findMany({ select: { id: true } }).then((rows) => rows.map((r) => r.id));
    }

    if (recipients.length === 0) {
      return NextResponse.json(
        { success: true, sent: 0, message: 'No hay destinatarios en ese segmento.' },
        { status: 200 }
      );
    }

    // 5. Encolar la notificación GENERAL para cada destinatario
    const cleanTitle = title.trim().slice(0, 120);
    const cleanMessage = message.trim();
    await Promise.all(
      recipients.map((uid) => sendGeneralNotification(uid, `📢 ${cleanTitle}`, cleanMessage))
    );

    return NextResponse.json({
      success: true,
      sent: recipients.length,
      segment: seg,
      message: `Mensaje encolado para ${recipients.length} usuario${recipients.length === 1 ? '' : 's'} — se entrega en el próximo ciclo del cron.`,
    });
  } catch (error) {
    console.error('Error al enviar broadcast (admin):', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
