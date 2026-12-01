// ============================================
// NEXT.JS CONFIG - PalomaGest (Web App + PWA + APK)
// ============================================
// - PWA (Service Worker, manifest, cache offline)
// - Optimización de imágenes (Cloudinary + Vercel Blob)
// - Headers CORS para API routes + PWA manifest
// - Validación estricta de TypeScript en build
//
// MODO MÓVIL (APK con Capacitor):
// Cuando MOBILE_BUILD=1 se exporta la configuración móvil
// (output 'export', sin PWA ni API routes) en lugar de la
// web. Ver scripts/build-mobile.mjs.
// ============================================
import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";
import { withSentryConfig } from "@sentry/nextjs";

// ============================================
// Configuración para la APK (export estático):
// - output 'export' → genera /out con HTML/CSS/JS estático
// - Sin PWA (Capacitor maneja el ciclo de vida en APK)
// - Imágenes sin optimizar (las URLs ya apuntan a Cloudinary)
// - trailingSlash para rutas desde file:// en la APK
// ============================================
const mobileConfig: NextConfig = {
  output: 'export',
  images: {
    unoptimized: true,
  },
  trailingSlash: true,
  typescript: {
    ignoreBuildErrors: false,
  },
  // v4.3.3 (P2-24 del informe): activado — solo afecta al modo DEV
  // (doble invocación de efectos para detectar bugs); producción no
  // cambia. Estaba en false y ocultaba efectos duplicados/fugas.
  reactStrictMode: true,
};

const nextConfig: NextConfig = {
  // Dev: sin el indicador flotante de Next (ensucia las capturas del
  // harness del simulador y las pruebas visuales locales). No afecta
  // a producción.
  devIndicators: false,

  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.public.blob.vercel-storage.com',
      },
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
    ],
  },
  // Validación estricta de TypeScript durante build
  // (anteriormente estaba en true para evitar fallos en CI;
  //  ahora lo dejamos en false para detectar errores reales)
  typescript: {
    ignoreBuildErrors: false,
  },
  // v4.3.3 (P2-24 del informe): activado — solo afecta al modo DEV
  // (doble invocación de efectos para detectar bugs); producción no
  // cambia. Estaba en false y ocultaba efectos duplicados/fugas.
  reactStrictMode: true,

  // ============================================
  // HEADERS DE SEGURIDAD (Fase 1 → ampliado en Fase 3)
  // ============================================
  // v4.16.0 (PG-12, plan fase 2 §3.1): la CSP se RETIRÓ de aquí y vive
  // en src/middleware.ts como CSP con NONCE por respuesta (script-src
  // sin 'unsafe-inline' + 'strict-dynamic'). Motivo: dos headers CSP
  // se aplican por INTERSECCIÓN y una segunda política solo puede
  // endurecer en falso — con 'unsafe-inline' aquí, el nonce del
  // middleware no habría servido de nada. Fuente única de verdad.
  //
  // El resto de los headers de seguridad (aislamiento cross-origin de
  // Fase 3, HSTS, etc.) permanecen aquí: no interfieren con la CSP:
  //  - COOP same-origin: rompe la referencia window.opener contra
  //    ventanas de otros orígenes (Spectre-style attacks). NO afecta
  //    iframes — la MiniApp en Telegram sigue funcionando.
  //  - CORP same-origin: nuestros recursos solo pueden incrustarse
  //    en modo no-cors desde nuestro origen. Las navegaciones (top
  //    e iframe) NO están sujetas a CORP → MiniApp a salvo; las
  //    imágenes de Cloudinary se cargan desde SU dominio (sus
  //    headers, no los nuestros).
  //  - X-Permitted-Cross-Domain-Policies: none (legacy Flash/PDF).
  //  - COEP omitido deliberadamente: exigiría CORP en TODA imagen
  //    de terceros (Cloudinary) y rompería la app; solo se necesita
  //    para SharedArrayBuffer, que no usamos.
  //  - La APK no se ve afectada: sus assets se sirven localmente
  //    desde el WebView de Capacitor (androidScheme https://localhost)
  // ============================================
  async headers() {
    return [
      {
        // Headers de seguridad para TODAS las respuestas
        // (la CSP vive en src/middleware.ts desde v4.16.0)
        source: '/:path*',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
        ],
      },
      // v4.3.3 (P1-13 del informe): el CORS estático con origen '*' que
      // vivía aquí se MOVIÓ a src/proxy.ts — ahora es dinámico por
      // allowlist (APK Capacitor, dominio propio, previews, dev) y
      // rechaza orígenes desconocidos. Los headers estáticos
      // sobreescribían a los del proxy, así que esta entrada /api/:path*
      // se eliminó por completo (Next no admite una entrada con headers
      // vacíos).
      {
        // Manifest con MIME correcto (necesario para PWA installable)
        source: '/manifest.json',
        headers: [
          { key: 'Content-Type', value: 'application/manifest+json' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      {
        // Service Worker no debe cachearse agresivamente
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ];
  },
};

// ============================================
// Export: configuración móvil para APK si MOBILE_BUILD=1,
// configuración web (PWA + Sentry) en caso contrario
// (única sentencia export para mantener el módulo estático)
// ============================================
const isMobileBuild = process.env.MOBILE_BUILD === '1';

const withPWA = withPWAInit({
  dest: "public",
  reloadOnOnline: true,
  disable: process.env.NODE_ENV === "development",
  // W-4 (auditoría 2026-11-10): navegación offline a una página no
  // cacheada ya no muestra el error del navegador — cae al documento
  // de fallback (antes public/offline.html existía pero no estaba cableado).
  fallbacks: {
    document: "/offline.html",
  },
  workboxOptions: {
    disableDevLogs: true,
    // W-4: el SW nuevo toma el control apenas instala. ANTES el
    // comportamiento por defecto (waiting) hacía que "Actualizar
    // Ahora" = location.reload() sirviera el PRECACHE VIEJO: el
    // usuario "actualizaba", la versión quedaba marcada como vista
    // y seguía con código antiguo hasta otra recarga. Trade-off
    // documentado: una página abierta durante el cambio de versión
    // puede fallar al cargar un chunk renombrado — lo captura el
    // ScreenErrorBoundary (P0-W2) con su botón de recarga.
    skipWaiting: true,
    clientsClaim: true,
  },
  // W-4: retirado cacheOnFrontEndNav/aggressiveFrontEndNavCaching —
  // semántica agresiva heredada casi inerte (los assets _next/static
  // ya van precacheados) que solo añade entradas duplicadas.
});

// ============================================
// SENTRY (Fase 2): observa errores web (server + cliente).
// No-op sin DSN. Solo en el config WEB: el export estático
// de la APK no lleva instrumentación (los errores del WebView
// no son observables desde aquí; futura fase añadirá reporte
// nativo en la APK si se necesita).
// Sin authToken/org/project: la subida de sourcemaps queda
// desactivada (requiere crear un auth token de Sentry y las
// env SENTRY_AUTH_TOKEN/SENTRY_ORG/SENTRY_PROJECT).
// ============================================
const withSentry = (cfg: NextConfig): NextConfig =>
  withSentryConfig(cfg, {
    silent: true,
    disableLogger: true,
  });

export default isMobileBuild
  ? mobileConfig // Export estático: sin servidor, sin SW, sin headers
  : withSentry(withPWA(nextConfig));
