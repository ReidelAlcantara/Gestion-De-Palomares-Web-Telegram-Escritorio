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
  // CSP calibrada para PalomaGest:
  //  - script: https://telegram.org → telegram-web-app.js (script
  //    oficial inyectado en layout.tsx; sin él la MiniApp pierde
  //    expand/tema/initData nativo — corregido en Fase 3: la CSP
  //    de Fase 1 lo bloqueaba silenciosamente)
  //    https://www.qvapay.com → sdk-sim.js del SIMULADOR de mini-apps
  //    del panel de desarrollador QvaPay (Fase 1 del plan QvaPay:
  //    imprescindible para iterar el contorno qvapay sin desplegar
  //    la APK; en producción el puente window.QvaPay lo inyecta la
  //    app anfitriona y no requiere script)
  //  - style 'unsafe-inline': estilos inline de Next/Tailwind
  //    (sin nonces no hay alternativa en este modo)
  //  - img: Cloudinary (fotos) + Vercel Blob + avatares de Telegram
  //    + avatares de QvaPay (*.qvapay.com, scope profile — Fase 3)
  //  - connect: https://*.ingest.sentry.io → reportes del SDK de
  //    Sentry desde el navegador (sin esto, el DSN de cliente se
  //    hornea pero el navegador bloquea cada reporte)
  //  - frame-ancestors: Telegram Web carga la MiniApp en iframe y
  //    el SIMULADOR de QvaPay también (www.qvapay.com, Fase 1).
  //    (NÓtese que NO se envía X-Frame-Options: bloquearía las
  //    MiniApps en iframes; frame-ancestors es el mecanismo
  //    moderno y equivalente)
  //  - La APK no se ve afectada: sus assets se sirven localmente
  //    desde el WebView de Capacitor (androidScheme https://localhost)
  //
  // Headers añadidos en Fase 3 (aislamiento cross-origin):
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
  // ============================================
  async headers() {
    // v4.9.0 (PG-11 + PG-12 parcial, auditoría 2026-11-28):
    //  - script-src: https://www.qvapay.com SOLO en desarrollo (ahí es
    //    donde el layout carga el sdk-sim del simulador). En producción
    //    el simulador ya no se carga y la mini-app REAL de QvaPay
    //    inyecta su propio puente (sin script nuestro) → el origen
    //    sale de la lista de scripts ejecutables (reducción de
    //    superficie de cadena de suministro).
    //  - img/frame de qvapay.com se mantienen: avatares de perfil y la
    //    mini-app real corre embebida en un iframe de qvapay.com.
    //  - 'unsafe-inline' en scripts se mantiene documentado como deuda:
    //    Next.js inyecta scripts inline de hidratación y los anti-flash
    //    del layout; migrar a CSP con nonce por respuesta es la fase 2
    //    de endurecimiento (requiere middleware por-request).
    const isDev = process.env.NODE_ENV === 'development';
    const csp = [
      "default-src 'self'",
      // accounts.google.com: Google Identity Services (botón "Continuar
      // con Google" del login). Solo se usa si NEXT_PUBLIC_GOOGLE_CLIENT_ID
      // está configurado; listar el origen es inofensivo si no lo está.
      `script-src 'self' 'unsafe-inline' https://telegram.org https://accounts.google.com${isDev ? ' https://www.qvapay.com' : ''}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://res.cloudinary.com https://*.public.blob.vercel-storage.com https://t.me https://*.telegram.org https://lh3.googleusercontent.com https://*.qvapay.com",
      "font-src 'self' data:",
      "connect-src 'self' https://*.ingest.sentry.io https://accounts.google.com",
      "media-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      // Harness local del simulador de QvaPay (scripts/sim del repo +
      // sdk-sim real): en DESARROLLO se permite que un origen localhost
      // embeba la app para reproducir el simulador sin desplegar (el
      // sdk-sim oficial acepta localhost como origen simulador). En
      // producción el header queda exactamente igual que antes.
      ...(isDev
        ? ["frame-ancestors 'self' http://localhost:3311 http://127.0.0.1:3311 https://web.telegram.org https://*.telegram.org https://www.qvapay.com"]
        : ["frame-ancestors 'self' https://web.telegram.org https://*.telegram.org https://www.qvapay.com"]),
      // accounts.google.com en form-action: el script de GIS (Google
      // Identity Services, ux_mode 'redirect') navega a Google mediante
      // un <form method="post" action="https://accounts.google.com/gsi/…">
      // creado y enviado por JS. Sin este origen en form-action el
      // navegador BLOQUEA el submit ("Refused to send form data") y el
      // botón "Continuar con Google" no hace nada. Verificado contra el
      // client de GIS (createElement("form") + submit()) y la spec CSP
      // (form-action gobierna los targets de envío de formularios).
      "form-action 'self' https://accounts.google.com",
      // GIS renderiza su botón en un iframe de accounts.google.com
      "frame-src https://accounts.google.com",
    ].join('; ');

    return [
      {
        // Headers de seguridad para TODAS las respuestas
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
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
