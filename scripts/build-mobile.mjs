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
