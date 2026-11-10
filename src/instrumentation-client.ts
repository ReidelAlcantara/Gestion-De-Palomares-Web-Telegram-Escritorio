// ============================================
// SENTRY - Instrumentación del CLIENTE (Fase 2 + P1-15/A-4)
// ============================================
// Se activa SOLO si NEXT_PUBLIC_SENTRY_DSN está configurado
// (variable pública porque el navegador la necesita en build
// time — recuérdese: las NEXT_PUBLIC_* se "hornean" en el
// bundle, cambiarlas exige redeploy).
//
// Sin DSN, es un no-op total: el SDK se carga de forma
// perezosa (import dinámico) SOLO cuando hay DSN, así el
// bundle de producción no paga su peso si no se usa.
//
// P1-15 (A-4, auditoría 2026-11-10): la APK también reporta.
// El DSN se hornea en el build móvil (scripts/build-mobile.mjs
// avisa si falta) y el WebView local no aplica CSP de headers,
// así que los reportes salen sin tocar la CSP web. La etiqueta
// `platform` distingue apk / web / telegram / qvapay en el panel
// de Sentry — antes el canal de distribución principal (la APK
// con auto-update) era invisible si una release rompía algo.
// ============================================

// Detección de plataforma ANTES del init (el runtime de Capacitor
// se inyecta en el WebView antes de cualquier JS de la app)
function detectSentryPlatform(): string {
  if (typeof window === 'undefined') return 'server';
  const w = window as unknown as Record<string, unknown>;
  if (w.Capacitor) return 'apk';
  const qvapay = w.QvaPay as { ready?: unknown } | undefined;
  if (qvapay && typeof qvapay.ready === 'function') return 'qvapay';
  const tg = w.Telegram as { WebApp?: unknown } | undefined;
  if (tg?.WebApp) return 'telegram';
  return 'web';
}

if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  import('@sentry/nextjs').then((Sentry) => {
    Sentry.init({
      dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
      environment: process.env.NODE_ENV, // production en el build de Vercel
      // P1-15: distinguir el canal en el panel (apk/web/telegram/qvapay)
      initialScope: { tags: { platform: detectSentryPlatform() } },
      // Errores del navegador: solo reportar, sin trazas de
      // rendimiento en cliente (ahorra cuota del plan free)
      tracesSampleRate: 0,
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 0,
    });
  });
}

// ============================================
// Hook de navegación del App Router (Next 15.3+):
// requerido por el SDK para instrumentar transiciones de
// ruta. Carga perezosa: sin DSN no hace nada. Como el
// tracesSampleRate de cliente es 0, las trazas de
// navegación no se muestrean — el hook existe para cumplir
// el contrato del SDK sin coste de bundle.
// ============================================
export function onRouterTransitionStart(href: string, navigationType: string) {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
  void import('@sentry/nextjs').then((Sentry) => {
    Sentry.captureRouterTransitionStart(href, navigationType);
  });
}
