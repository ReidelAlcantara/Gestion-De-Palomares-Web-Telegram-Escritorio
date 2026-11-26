// ============================================
// WARM-UP DE NEON ANTES DE prisma migrate deploy
// ============================================
// (v4.3.11, incidente recurrente P1002 en los builds de Vercel)
//
// Síntoma: "Error: P1002 — Timed out trying to acquire a postgres
// advisory lock (SELECT pg_advisory_lock(72707369)). Timeout: 10000ms".
//
// Causa (diagnosticada con acceso directo a la BD): el advisory lock
// NO está retenido por nadie (pg_locks vacío) — el migrate falla
// porque el COMPUTE de Neon está suspendido (auto-suspend ~5 min sin
// tráfico) y su reactivación (cold-start) tarda más que el timeout de
// 10 s con el que prisma migrate intenta adquirir el lock. El build
// de Vercel corre ~2 min de "prisma generate" + "next build" antes de
// la fase de migrate: para entonces el compute se volvió a suspender
// (la app en producción no recibe tráfico durante el build) y el
// primer intento de conexión del migrate se encuentra el cold-start.
//
// Fix: conectar SIN prisma (pg puro) ANTES del migrate y esperar a
// que Neon termine de despertar. Una conexión TLS simple de ~1-30 s
// (reintentando) cuesta mucho menos que un deploy roto, y al llegar
// el migrate el compute ya está caliente y el advisory lock se
// adquiere en <1 s (verificado).
//
// No-op seguro: si DATABASE_URL no existe (build local de la APK)
// el script termina OK sin tocar nada.
//
// v4.4.0 (26/11/2026): dos ajustes tras DOS builds consecutivos en
// ERROR con P1002 (deploys 5b7e476/ca3f243, diagnosticado con el log
// real del build):
//   1. Techo 60 s → 120 s: el cold-start de Neon bajo carga puede
//      superar el minuto; rendirse a los 60 s dejaba el migrate
//      facing un compute aún dormido.
//   2. warmup() ahora se EXPORTA: scripts/migrate-deploy.mjs la
//      reutiliza para calentar JUSTO ANTES de cada intento de
//      migrate (antes el orden era warmup → prisma generate →
//      migrate, y el generate dejaba un hueco en el que Neon podía
//      volver a suspenderse). Este archivo sigue funcionando solo
//      como CLI para usos puntuales.
// ============================================
import { Client } from 'pg';

const TIMEOUT_MS = 120_000; // techo total del warm-up
const STEP_MS = 2_000; // espera entre intentos

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function warmup() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log('[db-warmup] sin DATABASE_URL — no-op (build local)');
    return;
  }

  const started = Date.now();
  let attempt = 0;
  // Un solo connect() de pg despierta el compute de Neon; el ciclo de
  // reintentos cubre el caso límite en que el despertar tarda más que
  // el connectionTimeoutMillis del primer intento.
  for (;;) {
    attempt++;
    const c = new Client({
      connectionString: url,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 15_000,
      statement_timeout: 10_000,
    });
    try {
      await c.connect();
      // SELECT trivial: fuerza la ruta de ejecución completa y confirma
      // que el compute responde, no solo que el TCP/TLS se estableció.
      await c.query('SELECT 1');
      await c.end();
      console.log(
        `[db-warmup] compute de Neon listo (intento ${attempt}, ${Math.round((Date.now() - started) / 1000)} s)`,
      );
      return;
    } catch (e) {
      await c.end().catch(() => {});
      if (Date.now() - started > TIMEOUT_MS) {
        // No romper el build por el warm-up: migrate deploy emitirá su
        // propio error si la BD sigue inalcanzable.
        console.warn(`[db-warmup] no confirmado tras ${TIMEOUT_MS / 1000} s — se continúa`);
        return;
      }
      console.warn(`[db-warmup] intento ${attempt} falló (${e.message}) — reintentando`);
      await sleep(STEP_MS);
    }
  }
}

// CLI: node scripts/db-warmup.mjs (uso puntual; el build usa
// migrate-deploy.mjs, que ya calienta antes de cada intento)
if (process.argv[1] && process.argv[1].endsWith('db-warmup.mjs')) {
  warmup();
}
