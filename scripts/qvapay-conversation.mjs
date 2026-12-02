// ============================================
// SCRIPT: Soporte de la Conversación de QvaPay (F9) - PalomaGest v4.23.0
// ============================================
// Plan maestro §7-Fase 9: "Soporte: responder Conversación cuando
// QvaPay lo solicite (obligación del desarrollador)" + verificación
// crítica del paso 3a del plan post-publicación (sandbox_mode OFF):
// con sandbox ON todo pago real entra como factura de prueba y el
// usuario recibiría Pro sin pagar.
//
//   node scripts/qvapay-conversation.mjs
//     → estado de la App (sandbox_mode ⚠️) + ficha mini-app +
//       últimos mensajes de la Conversación.
//
//   node scripts/qvapay-conversation.mjs --reply "texto"
//     → responde en la Conversación (máx 1.000 chars — límite de la
//       API; 5 mensajes/10 min por App).
//
//   node scripts/qvapay-conversation.mjs --check-sandbox
//     → solo verifica: exit 0 si sandbox_mode OFF, exit 2 si ON
//       (para encadenarlo en monitoreo sin leer salida).
//
// TOKEN DE SESIÓN (180 días): env QVAPAY_SESSION_TOKEN o el archivo
// work/qvapay-token.txt (chmod 600, fuera del repo — ver AGENTS). Si
// caducó, la renovación requiere el PIN que llega AL EMAIL DEL DUEÑO
// (no automatizable sin acceso al correo):
//   1. POST /auth/login           {email, password}        → 202
//   2. POST /auth/request-pin     {}                        → PIN al email
//   3. POST /auth/login           {email, password, two_factor_code: PIN} → token
// Sin token el script NO falla (exit 0 con aviso claro): pensado para
// correr en CI, donde el monitoreo es best-effort hasta renovar.
//
// Formas de respuesta defensivas: la API del panel no está cubierta
// por tests contractuales (los endpoints de sesión no tienen doc
// pública estable); el lector tolera variantes de nombres de campo y
// ante una forma desconocida imprime el JSON crudo — verificar la
// salida real en la primera corrida con token vivo.
// ============================================

import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { fileURLToPath } from 'url';

const API = 'https://api.qvapay.com';
const TIMEOUT_MS = 10_000; // mismo tope que qvapay.ts (P0-I3)

// UUID de la App de PalomaGest — PÚBLICO (vive en los docs del repo:
// ESTADO-DESARROLLO §4-F0). Override por env para cuentas de prueba.
const DEFAULT_APP_UUID = '24f1e44a-1eda-4df4-8440-5d8cb23d62f5';

// Límite documentado del endpoint de mensajes (plan §10.1)
export const MAX_MESSAGE_CHARS = 1000;

// ============================================
// Utilidades puras (testeadas en qvapay-postlaunch.test.ts)
// ============================================

/** Valida el texto de una respuesta de la Conversación. */
export function validateReply(text) {
  if (!text || !text.trim()) return { ok: false, error: 'Texto vacío' };
  if (text.length > MAX_MESSAGE_CHARS) {
    return { ok: false, error: `Texto de ${text.length} chars — el máximo es ${MAX_MESSAGE_CHARS}` };
  }
  return { ok: true };
}

/**
 * Normaliza un mensaje del thread tolerante a variantes de campo
 * (author/sender/from, message/text/body, created_at/createdAt, read/unread).
 * Devuelve {autor, texto, fecha, leido} o null si no parece mensaje.
 */
export function normalizeMessage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const autor = raw.author ?? raw.sender ?? raw.from ?? raw.user ?? '—';
  const texto = raw.message ?? raw.text ?? raw.body ?? raw.content ?? null;
  if (texto === null) return null;
  const fecha = raw.created_at ?? raw.createdAt ?? raw.date ?? raw.at ?? null;
  const leido = raw.read ?? raw.readed ?? raw.seen ?? null;
  return { autor: String(autor), texto: String(texto), fecha, leido };
}

/** Formatea el thread (ya normalizado) para lectura en consola. */
export function formatThread(messages) {
  return messages
    .map((m) => {
      const fecha = m.fecha ? ` · ${new Date(m.fecha).toISOString().slice(0, 16).replace('T', ' ')}` : '';
      return `[${m.autor}${fecha}]\n${m.texto}`;
    })
    .join('\n\n');
}

// ============================================
// Llamadas al panel (Bearer + timeout — mismas reglas que qvapay.ts)
// ============================================

function sessionToken() {
  if (process.env.QVAPAY_SESSION_TOKEN) return process.env.QVAPAY_SESSION_TOKEN;
  const file = resolve(process.cwd(), 'work/qvapay-token.txt');
  if (existsSync(file)) {
    const t = readFileSync(file, 'utf8').trim();
    if (t) return t;
  }
  return null;
}

async function qvaFetch(pathname, { method = 'GET', body } = {}) {
  const res = await fetch(`${API}${pathname}`, {
    method,
    headers: {
      Authorization: `Bearer ${sessionToken()}`,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // respuesta no-JSON (HTML de error del panel, vacío…): se reporta crudo
  }
  return { ok: res.ok, status: res.status, json, text: json ? null : text.slice(0, 500) };
}

// ============================================
// main
// ============================================

async function main() {
  const args = process.argv.slice(2);
  const replyIdx = args.indexOf('--reply');
  const replyText = replyIdx >= 0 ? args[replyIdx + 1] : null;
  const checkSandboxOnly = args.includes('--check-sandbox');
  const appUuid = process.env.QVAPAY_APP_UUID || DEFAULT_APP_UUID;

  // ── Detalle de la App: el paso 3a crítico (sandbox_mode OFF) ──
  const app = await qvaFetch(`/app/${appUuid}`);
  if (!app.ok) {
    // 401/403: token caducado o revocado — las instrucciones de
    // renovación (PIN al email del dueño) viven en la cabecera.
    console.error(`No se pudo leer la App (HTTP ${app.status}).`);
    console.error(
      app.status === 401 || app.status === 403
        ? 'El token de sesión caducó: renovarlo con login + PIN del email (ver cabecera del script).'
        : `Respuesta: ${app.text ?? JSON.stringify(app.json).slice(0, 300)}`
    );
    process.exit(app.status === 401 || app.status === 403 ? 0 : 1);
  }

  const appData = app.json?.app ?? app.json ?? {};
  const sandboxMode = appData.sandbox_mode ?? appData.sandboxMode ?? null;
  const sandboxOk = sandboxMode === false;

  console.log(`App ${appUuid}`);
  console.log(`• sandbox_mode: ${sandboxMode === null ? 'desconocido (forma no reconocida — ver JSON abajo)' : sandboxMode ? 'ON ⚠️  TODO pago real entra como factura de prueba' : 'OFF ✓'}`);
  if (app.json && Object.keys(appData).length > 0) {
    for (const k of ['status', 'enabled', 'waiting_on', 'name', 'slug']) {
      if (appData[k] !== undefined) console.log(`• ${k}: ${appData[k]}`);
    }
  }

  if (checkSandboxOnly) {
    if (!sandboxOk) {
      console.error('CHECK FALLO: sandbox_mode no está OFF (o no se pudo leer). Apagarlo: PATCH /app/{uuid} {"sandbox_mode": false} — crítico tras publicar.');
      process.exit(2);
    }
    console.log('CHECK OK: sandbox_mode OFF.');
    process.exit(0);
  }

  // ── Ficha + Conversación ──
  const mini = await qvaFetch(`/app/${appUuid}/miniapp`);
  if (!mini.ok) {
    console.error(`No se pudo leer la mini-app (HTTP ${mini.status}).`);
    process.exit(1);
  }
  const miniData = mini.json?.miniapp ?? mini.json ?? {};
  const rawThread =
    miniData.thread ?? miniData.conversation ?? mini.json?.thread ?? mini.json?.conversation ?? null;
  const messages = Array.isArray(rawThread)
    ? rawThread.map(normalizeMessage).filter(Boolean)
    : [];
  const last = messages.slice(-10);

  console.log('');
  console.log(`Conversación con QvaPay — ${messages.length} mensaje${messages.length === 1 ? '' : 's'} en el thread${last.length ? ` (últimos ${last.length})` : ''}:`);
  if (last.length) {
    console.log('');
    console.log(formatThread(last));
  } else {
    console.log('(sin mensajes reconocibles — forma del thread no reconocida, JSON completo:)');
    console.log(JSON.stringify(mini.json, null, 2).slice(0, 3000));
  }

  // ── Responder (si pidieron --reply) ──
  if (replyIdx >= 0) {
    const check = validateReply(replyText);
    if (!check.ok) {
      console.error(`ERROR: ${check.error}`);
      process.exit(1);
    }
    // Responder SIEMPRE por la Conversación (regla del orquestador);
    // el límite de la API es 5 mensajes/10 min por App.
    const sent = await qvaFetch(`/app/${appUuid}/miniapp/messages`, {
      method: 'POST',
      body: { message: replyText },
    });
    if (!sent.ok) {
      console.error(`No se pudo enviar la respuesta (HTTP ${sent.status}): ${sent.text ?? JSON.stringify(sent.json).slice(0, 300)}`);
      process.exit(1);
    }
    console.log('Respuesta enviada a la Conversación ✓ (límite de la API: 5 mensajes/10 min)');
  }
}

// Solo ejecutar como script directo (los tests importan las puras).
// Sin token: salir 0 con aviso claro (CI best-effort, no fallo de build).
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!sessionToken()) {
    console.log('⚠️  Sin token de sesión de QvaPay (env QVAPAY_SESSION_TOKEN o work/qvapay-token.txt).');
    console.log('El soporte de la Conversación y la verificación de sandbox_mode quedan pendientes de renovar el token (login + PIN al email del dueño — ver cabecera del script).');
    process.exit(0);
  }

  main().catch((e) => {
    console.error('ERROR:', e.name === 'TimeoutError' ? 'timeout 10 s (API de QvaPay)' : e.message);
    process.exit(1);
  });
}
