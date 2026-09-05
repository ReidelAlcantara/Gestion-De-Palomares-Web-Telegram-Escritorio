// ============================================
// SENTRY - Instrumentación del SERVIDOR (Fase 2)
// ============================================
// Se activa SOLO si está configurado el DSN:
//   Vercel → Settings → Environment Variables:
//     SENTRY_DSN = https://<key>@oXXXX.ingest.sentry.io/XXXX
//
// Sin DSN, este archivo es un no-op (cero overhead).
// El usuario crea la cuenta gratuita en sentry.io y añade
// la variable; no requiere cambios de código.
//
// (Este archivo lo carga Next automáticamente en runtime
// nodejs: register() se ejecuta al iniciar cada instancia.)
// ============================================
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  // SENTRY_DSN es "Sensitive" en Vercel (enmascarada); como red de
  // seguridad, si quedara vacía se usa la pública como fuente única.
  const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return; // No configurado: instrumentación desactivada

  const Sentry = await import('@sentry/nextjs');
  Sentry.init({
    dsn,
    environment: process.env.VERCEL_ENV ?? 'development', // production | preview | development
    // Precio/uso razonable en plan free: 10% de las trazas de
    // rendimiento; los ERRORES siempre se reportan completos
    tracesSampleRate: 0.1,
  });
}

// ============================================
// Next 16: hook nativo que reporta errores de route handlers,
// server components y actions. La firma de Next es
// (error, request, context) — el MISMO orden que espera
// Sentry.captureRequestError, así que se reenvían tal cual.
// ============================================
export async function onRequestError(
  error: unknown,
  request: {
    path: string;
    method: string;
    headers: Record<string, string | string[] | undefined>;
  },
  context: {
    routerKind: 'Pages Router' | 'App Router';
    routePath: string;
    routeType: 'render' | 'route' | 'action' | 'proxy';
  }
) {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (!process.env.SENTRY_DSN && !process.env.NEXT_PUBLIC_SENTRY_DSN) return; // No configurado: no reportar

  const Sentry = await import('@sentry/nextjs');
  return Sentry.captureRequestError(error, request, context);
}
