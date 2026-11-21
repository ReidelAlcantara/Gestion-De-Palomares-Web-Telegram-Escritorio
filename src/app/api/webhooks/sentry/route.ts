// ============================================
// API: /api/webhooks/sentry — Sentry → Telegram (F8)
// ============================================
// POST - Recibe los webhooks de Sentry (org ada-surl) y reenvía
//        al chat del dueño por el bot de Telegram, en segundos.
//
// Flujo: error en la app → Sentry agrupa el issue → webhook
//        aquí → sendTelegramMessage → 🔔 notificación push.
//
// Recursos aceptados (header Sentry-Hook-Resource):
//  - issue (action: created/resolved/unresolved/…) → payload con
//    data.issue completo (title, culprit, count, permalink…)
//  - event_alert (action: triggered — "Alert rule firing") →
//    payload con data.event (issue_alerts con condición custom)
//
// SEGURIDAD (fail-closed, mismo patrón que /webhooks/telegram):
//  - Firma obligatoria: Sentry-Hook-Signature = HMAC-SHA256 hex
//    del cuerpo CRUDO con SENTRY_WEBHOOK_SECRET (docs oficiales:
//    "an HMAC-SHA256 hex digest of the exact request body bytes").
//    Se compara timing-safe (auditoría B3) y JAMÁS se re-serializa
//    el body para validar.
//  - Sin SENTRY_WEBHOOK_SECRET configurado → 401 siempre: nadie
//    puede usar este endpoint para spamear el chat del admin.
//  - Solo acciones informativas; sin BD ni entregas de producto.
//
// ANTI-SPAM por issue (deduplicación):
//  - Un issue NUEVO notifica siempre.
//  - resolved/unresolved (reapertura) notifican también: son los
//    dos cambios de estado que el dueño necesita conocer.
//  - assigned/archived y acciones desconocidas se ignoran (2xx):
//    no despiertan al admin de madrugada.
//  - Umbral por issue: como máximo 1 mensaje cada 10 min por
//    issue id (memoria por instancia — suficiente para avisar,
//    no para silenciar una tormenta de regresiones distintas).
//    Sentry ya agrupa los eventos repetidos en UN issue, así que
//    esto solo corta ráfagas de webhooks del mismo issue.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { createHmac, timingSafeEqual } from 'crypto';
import {
  buildSentryTelegramMessage,
  SentryWebhookPayload,
} from '@/lib/sentry-webhook';
import { sendTelegramMessage } from '@/lib/telegram-notify';

// Actions que notifican; el resto se asume (2xx silencioso)
const NOTIFY_ACTIONS = new Set(['created', 'resolved', 'unresolved', 'triggered']);

// Deduplicación por issue: 1 mensaje / 10 min / issue id
const DEDUP_WINDOW_MS = 10 * 60 * 1000;
const recentNotifications = new Map<string, number>();

function cleanupDedupMap(): void {
  const now = Date.now();
  for (const [key, ts] of recentNotifications) {
    if (now - ts > DEDUP_WINDOW_MS) recentNotifications.delete(key);
  }
}

export async function POST(request: NextRequest) {
  try {
    // ── 1. Verificación de firma (FAIL-CLOSED) ──
    // HMAC-SHA256 hex del cuerpo CRUDO con el secret compartido.
    // El cuerpo se lee UNA vez como texto: parsear y re-serializar
    // cambiaría los bytes y rompería la firma.
    const WEBHOOK_SECRET = process.env.SENTRY_WEBHOOK_SECRET || '';
    const signature = request.headers.get('sentry-hook-signature') || '';

    if (!WEBHOOK_SECRET || !signature) {
      console.error('[SENTRY WEBHOOK] Firma faltante o secret no configurado');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rawBody = await request.text();
    const expected = createHmac('sha256', WEBHOOK_SECRET).update(rawBody, 'utf8').digest('hex');

    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      console.error('[SENTRY WEBHOOK] Firma inválida');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // ── 2. Parseo del evento ──
    let payload: SentryWebhookPayload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      // Firma válida pero cuerpo corrupto: 2xx para que Sentry no
      // reintente indefinidamente (mismo criterio que QvaPay)
      console.error('[SENTRY WEBHOOK] Cuerpo no-JSON con firma válida');
      return NextResponse.json({ ok: true });
    }

    // ── 3. Filtrado por acción ──
    const action = payload.action || '';
    if (!NOTIFY_ACTIONS.has(action)) {
      console.log('[SENTRY WEBHOOK] Acción ignorada:', action);
      return NextResponse.json({ ok: true });
    }

    // ── 4. Deduplicación por issue (anti-spam) ──
    const issueKey =
      payload.data?.issue?.id ||
      payload.data?.event?.issue_id ||
      payload.data?.event?.event_id ||
      '';
    if (issueKey && (action === 'created' || action === 'triggered')) {
      cleanupDedupMap();
      const last = recentNotifications.get(issueKey);
      const now = Date.now();
      if (last && now - last < DEDUP_WINDOW_MS) {
        console.log('[SENTRY WEBHOOK] Dedup: issue notificado hace poco:', issueKey);
        return NextResponse.json({ ok: true, deduped: true });
      }
      recentNotifications.set(issueKey, now);
    }

    // ── 5. Formato y envío a Telegram ──
    const message = buildSentryTelegramMessage(payload, 'PalomaGest');
    if (!message) {
      // Payload sin issue/event (p. ej. resource "installation"):
      // nada que notificar, pero se reconoce el webhook
      console.log('[SENTRY WEBHOOK] Sin issue/event en el payload');
      return NextResponse.json({ ok: true });
    }

    const ADMIN_TELEGRAM_ID = process.env.ADMIN_TELEGRAM_ID || '';
    if (!ADMIN_TELEGRAM_ID) {
      console.error('[SENTRY WEBHOOK] ADMIN_TELEGRAM_ID no configurado — mensaje no enviado');
      return NextResponse.json({ ok: true });
    }

    const sent = await sendTelegramMessage(ADMIN_TELEGRAM_ID, message);
    if (!sent) {
      // Telegram caído NO debe hacer reintentar a Sentry en bucle
      // (sendTelegramMessage ya registró el fallo): 2xx asumiendo
      console.error('[SENTRY WEBHOOK] No se pudo entregar el mensaje de Telegram');
    }

    console.log('[SENTRY WEBHOOK] Notificación enviada (action=%s, issue=%s)', action, issueKey);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[SENTRY WEBHOOK] Error:', error);
    // 500 solo para fallos inesperados (Sentry reintenta con backoff)
    return NextResponse.json({ error: 'Webhook Error' }, { status: 500 });
  }
}
