// ============================================
// ENVÍO DE MENSAJES DEL BOT DE TELEGRAM (server-only)
// ============================================
// Helper compartido por el webhook de Telegram, las rutas de licencia
// y el cron de notificaciones. Centraliza los dos fixes del hallazgo
// T-1 (auditoría 2026-11-10, acción P1-9):
//
//  (a) escapeTelegramMarkdown: los mensajes viajan con
//      parse_mode:'Markdown' (legacy). Cualquier valor interpolado
//      que contenga `_`, `*`, `` ` `` o `[` rompe el parseo y la API
//      responde 400 — el mensaje NO se entrega y, antes de este fix,
//      el fallo era invisible (el resultado del fetch se ignoraba).
//      Todo valor dinámico (username, notas, nombres) debe pasar por
//      este escape antes de interpolarse.
//
//  (b) sendTelegramMessage comprueba res.ok y REGISTRA los fallos
//      (console.error) sin lanzar: una notificación fallida jamás
//      rompe el flujo que la origina (pago, aprobación, cron).
// ============================================

/** Escapa los caracteres especiales del parse_mode Markdown (legacy). */
export function escapeTelegramMarkdown(text: string): string {
  // En el Markdown legacy de Telegram se escapan: _ * ` [
  // (los enlaces [x](y) no se usan en los mensajes de esta app).
  return text.replace(/[_*`[]/g, (c) => `\\${c}`);
}

/**
 * Envía un mensaje por el bot de Telegram con parse_mode Markdown.
 * Devuelve true si la API respondió ok; false y console.error si no.
 * Nunca lanza.
 */
export async function sendTelegramMessage(
  chatId: string,
  text: string,
  opts?: {
    /** reply_markup ya construido (p. ej. inline_keyboard). */
    replyMarkup?: unknown;
  }
): Promise<boolean> {
  const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
  if (!BOT_TOKEN) {
    console.error('[TELEGRAM] TELEGRAM_BOT_TOKEN no configurado — mensaje no enviado');
    return false;
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // 2026-11-14 (auditoría S-3): sin timeout, un hang de la Bot API
      // congela la notificación/webhook hasta maxDuration (30 s)
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
        ...(opts?.replyMarkup ? { reply_markup: opts.replyMarkup } : {}),
      }),
    });

    if (!res.ok) {
      // T-1(a): un 400 (Markdown roto, chat bloqueado…) deja de ser
      // silencioso — queda en logs con el cuerpo de la respuesta.
      const body = await res.text().catch(() => '');
      console.error(`[TELEGRAM] sendMessage ${res.status} a ${chatId}:`, body.slice(0, 300));
      return false;
    }
    return true;
  } catch (error) {
    console.error('[TELEGRAM] sendMessage error:', error);
    return false;
  }
}
