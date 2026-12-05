// ============================================
// CONFIG DEL WEBHOOK DEL BOT - PalomaGest (v4.25.2)
// ============================================
// FUENTE ÚNICA de los tipos de update que el webhook declara manejar
// (parámetro allowed_updates de setWebhook de la Bot API).
//
// HISTORIA (el bug que motiva este módulo): el webhook se registró por
// última vez el 2026-11-14 con allowed_updates = ["message",
// "pre_checkout_query"] — en aquel entonces el bot no tenía botones
// inline. Después llegaron v4.5.0 (botones «✅ Aprobar»/«❌ Rechazar»
// de licencias) y v4.6.0 («✅ Conceder acceso»/«Cancelar» del login
// web por código), pero NADIE volvió a llamar setWebhook: Telegram
// filtraba los callback_query en origen y TODOS los botones inline
// del bot pulsaban en el vacío (el usuario veía el spinner del botón
// y nunca recibía respuesta). El registro vivía solo en la memoria de
// una sesión de mantenimiento — este módulo lo baja a código, lo usa
// el script scripts/set-telegram-webhook.mjs y el test de contrato
// telegram-webhook-updates.test.ts impide que vuelva a divergir del
// handler (src/app/api/webhooks/telegram/route.ts).
//
// REGLA: cada tipo listado aquí debe tener rama de manejo en la ruta
// del webhook, y cada rama de la ruta que despache por tipo de update
// debe estar listada aquí. Añadir un botón inline nuevo NO requiere
// tocar esto (callback_query ya está), pero añadir un tipo de update
// nuevo (p. ej. message_reaction) sí — y el test falla hasta que
// ambos lados se toquen a la vez.
// ============================================

/**
 * Tipos de update que Telegram debe entregar al webhook:
 * - message: comandos del admin, /start (login por código), fotos de
 *   comprobante y pagos exitosos (successful_payment viaja en message).
 * - callback_query: TODOS los botones inline del bot (weblogin:<code>,
 *   lic:approve:/lic:reject:) — sin esto, ningún botón responde.
 * - pre_checkout_query: validación del importe ANTES de cobrar en el
 *   pago con Telegram Stars.
 */
export const WEBHOOK_ALLOWED_UPDATES = [
  'message',
  'callback_query',
  'pre_checkout_query',
] as const;

export type WebhookUpdateType = (typeof WEBHOOK_ALLOWED_UPDATES)[number];
