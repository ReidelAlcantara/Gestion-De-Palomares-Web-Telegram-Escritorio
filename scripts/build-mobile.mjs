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
//      incluirlas) y lo restaura siempre al final
//   3. Ejecuta `next build --webpack` con las variables
//      de entorno del proceso
//
// Uso:
//   NEXT_PUBLIC_APP_URL="https://tu-app.vercel.app" npm run mobile:build
// ============================================
import { spawnSync } from 'node:child_process';
import { existsSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = path.join(root, 'src', 'app', 'api');
const apiDirDisabled = path.join(root, 'src', 'app', '_api_disabled_for_mobile');

// Activar modo móvil (next.config.ts lee esta variable)
process.env.MOBILE_BUILD = '1';

let apiMoved = false;

function restoreApiDir() {
  if (apiMoved && existsSync(apiDirDisabled)) {
    renameSync(apiDirDisabled, apiDir);
    console.log('[mobile-build] API routes restauradas ✓');
  }
}

try {
  // Mover API routes fuera del tree durante el export estático
  if (existsSync(apiDir)) {
    renameSync(apiDir, apiDirDisabled);
    apiMoved = true;
    console.log('[mobile-build] API moves temporalmente excluidas del build estático...');
  }

  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const result = spawnSync(npx, ['next', 'build', '--webpack'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env },
    shell: true,
  });

  restoreApiDir();
  process.exit(result.status ?? 1);
} catch (error) {
  restoreApiDir();
  console.error('[mobile-build] Error:', error);
  process.exit(1);
}
