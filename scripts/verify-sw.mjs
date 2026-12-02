// ============================================
// VERIFICACIÓN DEL SERVICE WORKER GENERADO (Fase 3, ítem 7 — PG-30)
// ============================================
// Aserciones sobre el sw.js RESULTANTE del build (public/sw.js). Corre
// en el CI justo después de `npm run build` y es la compuerta que
// garantiza que la regla "apis" del default del plugin (NetworkFirst
// para TODAS las GET same-origin /api/** — cacheaba respuestas
// AUTENTICADAS en Cache API) NUNCA vuelva por accidente (p. ej. tras
// una actualización del plugin que cambie sus defaults).
//
// Uso:  node scripts/verify-sw.mjs [ruta-del-sw.js]
//       (default: public/sw.js — la ruta que genera el build web)
// ============================================
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const swPath = resolve(process.argv[2] ?? 'public/sw.js');

if (!existsSync(swPath)) {
  console.error(`[verify-sw] No existe ${swPath} — el sw.js se genera en el build web (npm run build).`);
  console.error('[verify-sw] (El export móvil MOBILE_BUILD=1 no genera SW: es esperado en ese contexto)');
  process.exit(1);
}

const sw = readFileSync(swPath, 'utf-8');
let failures = 0;

const assertAbsent = (pattern, label) => {
  if (pattern.test(sw)) {
    console.error(`✗ ${label} — ENCONTRADO en el sw.js generado`);
    failures++;
  } else {
    console.log(`✓ Ausente: ${label}`);
  }
};

const assertPresent = (needle, label) => {
  if (sw.includes(needle)) {
    console.log(`✓ Presente: ${label}`);
  } else {
    console.error(`✗ ${label} — NO encontrado en el sw.js generado`);
    failures++;
  }
};

// ============================================
// 1. NINGUNA respuesta de /api/** en caché runtime del SW (el hallazgo)
// ============================================
// La regla del default del plugin: NetworkFirst con cacheName "apis"
// para GET same-origin /api/**. Nada de ella debe existir. Sus tres
// huellas dactilares (OJO: las reglas "pages" seguras usan la NEGACIÓN
// !pathname.startsWith("/api/") — eso es LEGAL y no se toca):
//   a) cacheName "apis"
//   b) la cláusula de excepción /api/auth/callback (solo existía ahí)
//   c) el matcher POSITIVO !!var.startsWith("/api/") (coerción doble
//      negación del default; las reglas seguras siempre lo niegan)
assertAbsent(/cacheName\s*:\s*["']apis["']/, 'cacheName "apis" (la regla del default del plugin)');
assertAbsent(/["']\/api\/auth\/callback["']/, 'cláusula de excepción /api/auth/callback (solo existía en la regla "apis")');
assertAbsent(/!!\w+\.startsWith\(\s*["']\/api\/["']\s*\)/, 'matcher POSITIVO !!var.startsWith("/api/") (la ruta runtime de /api/**)');
// Red de seguridad: ninguna cache runtime declarada cuyo nombre sea
// específicamente para APIs (por si un default futuro usa otro nombre)
assertAbsent(/cacheName\s*:\s*["']api[s]?[-_](cache|responses|responses-cache)["']/, 'cacheName tipo "api-cache"');

// ============================================
// 2. Las reglas seguras SÍ siguen (el array explícito no se perdió)
// ============================================
assertPresent('"pages"', 'caché runtime "pages" (documentos, excluye /api)');
assertPresent('"static-image-assets"', 'caché runtime de imágenes estáticas');
assertPresent('"next-static-js-assets"', 'caché runtime de chunks _next/static');
assertPresent('"cross-origin"', 'caché runtime cross-origin (imágenes Cloudinary)');

// ============================================
// 3. Es un SW de precarga real (sanity del build)
// ============================================
assertPresent('precacheAndRoute', 'precacheAndRoute (workbox precache)');

console.log('');
if (failures > 0) {
  console.error(`[verify-sw] ${failures} aserción(es) fallida(s) — el sw.js generado NO cumple el contrato de la Fase 3 (PG-30)`);
  process.exit(1);
}
console.log('[verify-sw] sw.js verificado: ninguna respuesta de /api/** queda cacheada por el SW ✓');
