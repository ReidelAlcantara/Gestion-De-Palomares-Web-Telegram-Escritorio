// ============================================
// SCRIPT: Build Móvil (APK) - PalomaGest
// ============================================
// Genera el build estático (/out) que se empaqueta
// en la APK de Android con Capacitor.
//
// FIX: el script anterior usaba `next build --config`
// que NO está soportado por el CLI de Next 16 (el flag
// --config no existe y el build fallaba). Este script:
//   1. Activa MOBILE_BUILD=1 (next.config.ts exporta
//      la configuración móvil: output 'export', sin PWA)
//   2. Renombra temporalmente src/app/api (las API routes
//      viven en Vercel; un export estático no puede
//      incluirlas) y src/lib/__tests__ (los tests importan
//      las rutas API estáticamente y romperían el type-check
//      del build; no son parte del bundle) — restaurados al final
//   3. Ejecuta `next build --webpack` con las variables
//      de entorno del proceso
//
// Uso:
//   NEXT_PUBLIC_APP_URL="https://tu-app.vercel.app" npm run mobile:build
// ============================================
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Directorios que solo existen para el build web/CI y deben
// salir del tree durante el export estático móvil
const MOBILE_EXCLUDED = [
  { dir: path.join(root, 'src', 'app', 'api'), label: 'API routes' },
  { dir: path.join(root, 'src', 'lib', '__tests__'), label: 'tests de integración (importan rutas API)' },
  // v4.8.1: la página pública /p/[token] es un SERVER component con
  // acceso directo a BD (v4.4.0) — incompatible con output:'export'.
  // En la APK nunca se navega a /p/: los enlaces compartidos se
  // generan como URLs absolutas al dominio web y se abren en el
  // navegador del sistema (src/lib/pigeon-export.ts).
  { dir: path.join(root, 'src', 'app', 'p'), label: 'página pública /p/[token] (server component con BD)' },
];

// Activar modo móvil (next.config.ts lee esta variable)
process.env.MOBILE_BUILD = '1';

const moved = [];

function restoreAll() {
  while (moved.length > 0) {
    const { dir, disabled } = moved.pop();
    if (existsSync(disabled)) {
      renameSync(disabled, dir);
      console.log(`[mobile-build] restaurado: ${path.relative(root, dir)} ✓`);
    }
  }
}

// ============================================
// v4.2.0 (auditoría A2): blindaje del restore.
// (a) Señales: si el proceso muere por SIGINT/SIGTERM durante el
//     build, las carpetas excluidas (src/app/api, __tests__) quedan
//     movidas a .mobile-build-excluded/ — y el build WEB no falla sin
//     ellas (rutas file-based) → deploy a Vercel SIN backend: outage
//     silencioso. Ahora se restauran antes de salir.
// (b) Guard de arranque: si un run anterior murió y dejó restos en
//     .mobile-build-excluded/, se restauran ANTES de excluir nada.
// ============================================
function restoreStaleExcluded() {
  const staging = path.join(root, '.mobile-build-excluded');
  if (!existsSync(staging)) return;
  const targets = {
    api: path.join(root, 'src', 'app', 'api'),
    __tests__: path.join(root, 'src', 'lib', '__tests__'),
    p: path.join(root, 'src', 'app', 'p'),
  };
  for (const [name, target] of Object.entries(targets)) {
    const staged = path.join(staging, name);
    if (existsSync(staged) && !existsSync(target)) {
      renameSync(staged, target);
      console.warn(`[mobile-build] restaurados restos de una corrida previa: ${path.relative(root, target)} (guard)`);
    }
  }
}

// Guard de arranque: restos de una corrida interrumpida
restoreStaleExcluded();

// ============================================
// P1-15 (A-4, auditoría 2026-11-10): observabilidad de la APK.
// El canal de distribución principal (APK con auto-update) era
// invisible si una release rompía el WebView. El DSN de cliente es
// PÚBLICO por diseño (ya viaja en el bundle web) y el WebView local
// no aplica CSP de headers — basta hornearlo en este build.
// Sin él, instrumentation-client.ts queda en no-op: avisamos fuerte
// para que ninguna release salga sin reporte de errores.
// ============================================
if (!process.env.NEXT_PUBLIC_SENTRY_DSN) {
  console.warn('');
  console.warn('obile-build] ⚠️  NEXT_PUBLIC_SENTRY_DSN no está configurada.');
  console.warn('obile-build]    La APK saldrá SIN reporte de errores (Sentry en no-op).');
  console.warn('obile-build]    Exporta el DSN de cliente antes de compilar la release:');
  console.warn('obile-build]    NEXT_PUBLIC_SENTRY_DSN="https://…@ingest.sentry.io/…" npm run mobile:sync');
  console.warn('');
} else {
  console.log('obile-build] Sentry de cliente horneado en la APK (P1-15) ✓');
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    restoreAll();
    restoreStaleExcluded();
    process.exit(130);
  });
}
process.on('uncaughtException', (err) => {
  console.error('[mobile-build] Excepción no capturada:', err);
  restoreAll();
  restoreStaleExcluded();
  process.exit(1);
});

try {
  // Mover fuera del tree durante el export estático. Destino:
  // .mobile-build-excluded/ (fuera del include de tsconfig, listado en
  // su exclude) para que el type-check de next build no los vea.
  const staging = path.join(root, '.mobile-build-excluded');
  mkdirSync(staging, { recursive: true });
  for (const { dir, label } of MOBILE_EXCLUDED) {
    if (existsSync(dir)) {
      const disabled = path.join(staging, path.basename(dir));
      renameSync(dir, disabled);
      moved.push({ dir, disabled });
      console.log(`[mobile-build] excluidos del build estático: ${label}...`);
    }
  }

  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const result = spawnSync(npx, ['next', 'build', '--webpack'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env },
    shell: true,
  });

  restoreAll();
  process.exit(result.status ?? 1);
} catch (error) {
  restoreAll();
  console.error('[mobile-build] Error:', error);
  process.exit(1);
}
