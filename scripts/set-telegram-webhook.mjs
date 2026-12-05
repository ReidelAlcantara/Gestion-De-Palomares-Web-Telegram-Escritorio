#!/usr/bin/env node
// ============================================
// REGISTRO DEL WEBHOOK DEL BOT DE TELEGRAM - PalomaGest (v4.25.2)
// ============================================
// Registra (o corrige) el webhook del bot contra la Bot API de
// Telegram con la MISMA lista de allowed_updates que declara manejar
// la ruta src/app/api/webhooks/telegram/route.ts.
//
// POR QUÉ EXISTE ESTE SCRIPT (v4.25.2, incidente «botón Conceder
// acceso»): el registro del webhook se hizo a mano (curl) el
// 2026-11-14 con allowed_updates = [message, pre_checkout_query].
// Los botones inline llegaron después (v4.5.0/v4.6.0) y como el
// registro no se repitió, Telegram NUNCA entregó los callback_query:
// el usuario pulsaba «✅ Conceder acceso» y el botón moría en el
// vacío (nadie llamaba answerCallbackQuery). Este script es la forma
// reproducible de re-registrar el webhook: sin memoria de sesión, sin
// curl artesanal, con verificación posterior (getWebhookInfo) y con
// la lista de tipos SIEMPRE sincronizada con el handler — el test
// src/lib/__tests__/telegram-webhook-updates.test.ts rompe CI si
// alguien desincroniza script ↔ ruta ↔ botones emitidos.
//
// USO:
//   node scripts/set-telegram-webhook.mjs            # registra + verifica
//   node scripts/set-telegram-webhook.mjs --check    # solo verifica (no registra)
//
// Variables de entorno (las mismas del despliegue):
//   TELEGRAM_BOT_TOKEN     (obligatoria) — token del bot
//   TELEGRAM_WEBHOOK_SECRET (obligatoria) — secret_token del webhook.
//                          OJO: cada setWebhook REEMPLAZA la config
//                          completa; si se omite el secret_token, el
//                          webhook queda SIN firma y la ruta (fail
//                          closed) rechazaría TODO con 401. Por eso el
//                          script se niega a correr sin él.
//   NEXT_PUBLIC_APP_URL    (opcional) — base de la URL del webhook;
//                          por defecto el dominio de producción.
//
// NOTA OPERATIVA (rotación): el secret NO se puede leer de Vercel
// (env type=sensitive, por diseño). Si se pierde, se rota: generar un
// valor nuevo (openssl rand -hex 32), actualizarlo en Vercel,
// redesplegar y correr ESTE script con el nuevo valor.
// ============================================
import { pathToFileURL } from 'node:url';

// Debe reflejar EXACTAMENTE WEBHOOK_ALLOWED_UPDATES de
// src/lib/telegram-webhook-config.ts (fuente única en TS; este array
// es la copia ejecutable para Node puro — el test de contrato compara
// ambas y falla si divergen).
export const ALLOWED_UPDATES = ['message', 'callback_query', 'pre_checkout_query'];

const DEFAULT_APP_URL = 'https://gestiondepalomares.cu';
const API_BASE = 'https://api.telegram.org';

function fail(message) {
  console.error(`❌ ${message}`);
  process.exit(1);
}

/** Llama un método de la Bot API y devuelve { ok, ...payload }. */
async function botApi(method, body) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) fail('TELEGRAM_BOT_TOKEN no está configurada.');
  const res = await fetch(`${API_BASE}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify(body ?? {}),
  });
  return res.json();
}

/** Verifica contra getWebhookInfo que el registro coincide con este repo. */
async function verify() {
  const info = await botApi('getWebhookInfo');
  if (!info.ok) fail(`getWebhookInfo respondió !ok: ${info.description}`);
  const r = info.result;
  const registered = (r.allowed_updates ?? []).slice().sort();
  const expected = ALLOWED_UPDATES.slice().sort();
  const inSync =
    JSON.stringify(registered) === JSON.stringify(expected);
  console.log('URL registrada:      ', r.url);
  console.log('allowed_updates:     ', registered.join(', ') || '(default de Telegram)');
  console.log('pending_update_count:', r.pending_update_count ?? 0);
  if (r.last_error_message) {
    // El último error de entrega queda visible para diagnóstico
    console.log('last_error:          ', `${r.last_error_message} (hace ${Math.round((Date.now() / 1000 - r.last_error_date) / 60)} min)`);
  }
  if (!inSync) {
    console.error(`❌ allowed_updates DESINCRONIZADO: registrado [${registered}] ≠ esperado [${expected}]`);
    console.error('   Corre: node scripts/set-telegram-webhook.mjs');
    process.exit(1);
  }
  if (r.pending_update_count > 0) {
    console.warn(`⚠️  Hay ${r.pending_update_count} update(s) en cola sin entregar.`);
  }
  console.log('✅ Webhook en sincronía con el handler del repo.');
}

async function registerWebhook() {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || secret.length < 16) {
    fail(
      'TELEGRAM_WEBHOOK_SECRET no está configurada (o es trivial: <16 chars). ' +
        'Sin secret_token el webhook quedaría SIN firma y la ruta lo rechaza TODO (fail-closed 401).'
    );
  }
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || DEFAULT_APP_URL;
  const url = `${appUrl.replace(/\/+$/, '')}/api/webhooks/telegram`;

  // drop_pending_updates: false — los updates en cola son pagos/confirmaciones
  // legítimas que llegaron mientras el webhook estuvo caído; NO se descartan.
  const result = await botApi('setWebhook', {
    url,
    secret_token: secret,
    allowed_updates: ALLOWED_UPDATES,
    drop_pending_updates: false,
  });
  if (!result.ok) fail(`setWebhook respondió !ok: ${result.description}`);
  console.log(`✅ setWebhook OK → ${url}`);
  console.log(`   allowed_updates = [${ALLOWED_UPDATES.join(', ')}]`);
}

async function main() {
  const checkOnly = process.argv.includes('--check');
  if (!checkOnly) await registerWebhook();
  await verify();
}

// Solo auto-ejecuta cuando se corre como CLI (los tests importan el
// módulo para leer ALLOWED_UPDATES sin disparar llamadas de red).
const invokedAsCli =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedAsCli) {
  main().catch((error) => fail(`Error inesperado: ${error?.message ?? error}`));
}
