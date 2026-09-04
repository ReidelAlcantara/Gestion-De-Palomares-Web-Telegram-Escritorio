// ============================================
// SENTRY - Instrumentación del CLIENTE (Fase 2)
// ============================================
// Se activa SOLO si NEXT_PUBLIC_SENTRY_DSN está configurado
// (variable pública porque el navegador la necesita en build
// time — recuérdese: las NEXT_PUBLIC_* se "hornean" en el
// bundle, cambiarlas exige redeploy).
//
// Sin DSN, es un no-op total: el SDK se carga de forma
// perezosa (import dinámico) SOLO cuando hay DSN, así el
// bundle de producción no paga su peso si no se usa.
// ============================================
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  import('@sentry/nextjs').then((Sentry) => {
    Sentry.init({
      dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
      environment: process.env.NODE_ENV, // production en el build de Vercel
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
