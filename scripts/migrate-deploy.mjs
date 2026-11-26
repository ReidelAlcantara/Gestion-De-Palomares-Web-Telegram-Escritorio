// ============================================
// MIGRATE DEPLOY ANTI-P1002 - PalomaGest v4.4.0
// ============================================
// prisma migrate deploy con calentamiento previo y REINTENTOS.
//
// Origen (26/11/2026, diagnosticado con el log real del build de
// Vercel — deploys 5b7e476 y ca3f243 en ERROR):
//   "Error: P1002 — Timed out trying to acquire a postgres advisory
//    lock. Timeout: 10000ms."
// El advisory lock no está retenido por nadie: Neon está suspendido
// y su cold-start excede el timeout de 10 s del migrate. El warm-up
// de 60 s se rendía antes (warn-and-continue) y el migrate heredaba
// el compute dormido.
//
// Estrategia (por intento):
//   1. warmup() — pg puro, techo 120 s, espera un SELECT 1 real.
//   2. prisma migrate deploy (stdio heredado: el log del build ve
//      las migraciones que aplica).
//   3. Si falla: esperar 5 s y repetir (hasta 3 intentos). Cada
//      reintento recalienta — si el compute se re-suspendió entre el
//      warm-up y el lock, el segundo intento lo encuentra despierto.
//
// El coste peor caso (~7 min con 3 cold-starts completos) sigue
// siendo menor que un deploy roto: las migraciones son idempotentes
// (migrate deploy reanuda donde quedó).
// ============================================
import { spawn } from 'node:child_process';
import { warmup } from './db-warmup.mjs';

const MAX_ATTEMPTS = 3;
const RETRY_WAIT_MS = 5_000;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function runMigrateDeploy() {
  return new Promise((resolve) => {
    // npx resuelve node_modules/.bin aunque el PATH del hijo no lo
    // traiga (Vercel/Linux: prisma CLI está instalado por el build)
    const child = spawn('npx', ['prisma', 'migrate', 'deploy'], {
      stdio: 'inherit',
    });
    child.on('exit', (code) => resolve(code ?? 1));
    child.on('error', (err) => {
      console.error(`[migrate-deploy] no se pudo lanzar prisma: ${err.message}`);
      resolve(1);
    });
  });
}

let exitCode = 1;
for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
  console.log(`[migrate-deploy] intento ${attempt}/${MAX_ATTEMPTS} — calentando Neon…`);
  await warmup();
  exitCode = await runMigrateDeploy();
  if (exitCode === 0) {
    console.log('[migrate-deploy] migraciones aplicadas (o ya estaban al día)');
    process.exit(0);
  }
  const retrying = attempt < MAX_ATTEMPTS;
  console.warn(
    `[migrate-deploy] intento ${attempt} falló (exit ${exitCode})${
      retrying ? ` — esperando ${RETRY_WAIT_MS / 1000} s y reintentando` : ' — sin más intentos'
    }`
  );
  if (retrying) await sleep(RETRY_WAIT_MS);
}
process.exit(exitCode);
