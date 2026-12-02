// ============================================
// CSP CON NONCE POR RESPUESTA — Políticas y helpers
// PG-12 (plan fase 2 §3.1/§3.2) — v4.16.0
// ============================================
// Funciones PURAS de la CSP (testeables): la orquestación por-request
// vive en src/proxy.ts (convención de Next 16 — "middleware" está
// deprecado y no puede coexistir con proxy.ts).
//
// Arquitectura (fuente única de verdad: el proxy):
//   1. Un nonce ÚNICO por respuesta (crypto.randomUUID en base64).
//   2. El nonce viaja al REQUEST como `x-nonce` y como CSP del request
//      — mecanismo documentado del App Router: Next estampa ese nonce en
//      SUS propios <script> (hidratación, chunks y los next/script
//      beforeInteractive). Los server components que necesiten script
//      propio lo leen de `x-nonce` (await headers()).
//   3. La CSP se RETIRÓ de next.config.ts (dos CSP se aplican por
//      INTERSECCIÓN y una segunda política solo puede endurecer en
//      falso: con 'unsafe-inline' en una de ellas, la intersección
//      permite inline).
//
// Rollout de dos fases (§3.3) — CSP_MODE (variable de entorno):
//   - 'report-only' (default, fail-safe): la CSP ESTRICTA viaja como
//     Content-Security-Policy-Report-Only y la LEGACY (con
//     unsafe-inline) sigue como Content-Security-Policy — producción
//     nunca queda rota ni desprotegida mientras se observan violaciones.
//   - 'enforce': la CSP estricta viaja como Content-Security-Policy y
//     la legacy desaparece.
//
// La APK no pasa por aquí: su bundle es un export estático servido
// localmente por el WebView de Capacitor (CSP solo aplica al documento
// que sirve el servidor web).
// ============================================

/** v4.16.0 (PG-12): la CSP heredada de next.config.ts:111-158 se RETIRÓ de ahí y vive AQUÍ como política transitoria del modo report-only — byte a byte la que protegió producción hasta v4.15.0 (unsafe-inline incluido, la deuda que este bloque cierra). Se elimina al completar el flip a enforce (§3.3). Las ramas dev/prod se leen en cada llamada: idéntico en runtime y testeable por test. */
export function isDevEnv(): boolean {
  return process.env.NODE_ENV === 'development';
}

/**
 * frame-ancestors (§3.4, auditado contra docs/plan-qvapay-miniapps.md):
 * la mini-app corre embebida en iframe de web.telegram.org y la real de
 * QvaPay en www.qvapay.com (página pública /apps/<slug>). En dev además
 * el harness local del simulador (localhost:3311).
 */
export function frameAncestors(): string {
  return isDevEnv()
    ? "frame-ancestors 'self' http://localhost:3311 http://127.0.0.1:3311 https://web.telegram.org https://*.telegram.org https://www.qvapay.com"
    : "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org https://www.qvapay.com";
}

/** La política que protegió producción hasta v4.15.0 (transitoria del report-only). */
export function legacyCsp(): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' https://telegram.org https://accounts.google.com${isDevEnv() ? ' https://www.qvapay.com' : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://res.cloudinary.com https://*.public.blob.vercel-storage.com https://t.me https://*.telegram.org https://lh3.googleusercontent.com https://*.qvapay.com",
    "font-src 'self' data:",
    "connect-src 'self' https://*.ingest.sentry.io https://accounts.google.com",
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    frameAncestors(),
    "form-action 'self' https://accounts.google.com",
    "frame-src https://accounts.google.com",
  ].join('; ');
}

/**
 * CSP ESTRICTA (§3.1): script-src SIN 'unsafe-inline' — nonce por
 * respuesta + 'strict-dynamic' (las cargas dinámicas hechas por scripts
 * confiables heredan la confianza: el GIS de Google se inyecta tras la
 * hidratación por next/script afterInteractive y queda cubierto por el
 * nonce raíz).
 * style-src mantiene 'unsafe-inline' (§3.2.4): deuda deliberada y
 * documentada — re-verificada y fijada por el plan fase 4 B1 (v4.21.1).
 * Justificación técnica: Next no estampa el nonce en <style> ni en los
 * atributos style= (los componentes Radix/UI los usan y no admiten
 * nonce), y CSS inyectado no ejecuta script — el hallazgo PG-12 SIEMPRE
 * fue script-src, que está cerrado. Evidencia de producción (header del
 * 2026-12-02): la CSP enforce se sirve con script-src 'nonce-…'
 * 'strict-dynamic' https: SIN unsafe-inline. La decisión vive además en
 * docs/plan-fase4-endurecimiento.md §B1 (no es un olvido).
 * form-action/frame-src migran 1:1 de la legacy (validado contra el
 * repo: GIS ux_mode 'redirect' hace POST de un <form> creado por JS
 * hacia accounts.google.com y renderiza su botón en un iframe de ese
 * origen — sin ellos, el login con Google se rompe en enforce).
 * img/connect abren a https: (decisión del plan §3.1: la superficie que
 * importa es la ejecución de scripts; cargar imágenes/datos https de
 * cualquier origen no ejecuta código en nuestro origen).
 * upgrade-insecure-requests SOLO en producción: en dev/e2e el servidor
 * es http://localhost y el upgrade forzaría https inexistente.
 */
export function strictCsp(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'nonce-${nonce}' 'strict-dynamic' https:`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https:",
    "font-src 'self' data:",
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    frameAncestors(),
    "form-action 'self' https://accounts.google.com",
    "frame-src https://accounts.google.com",
    ...(process.env.NODE_ENV === 'production' ? ['upgrade-insecure-requests'] : []),
    // Endpoint propio opcional de reportes (§3.3.2): sin CSP_REPORT_URI
    // no se añade — la observación también va por Playwright (eventos
    // securitypolicyviolation) contra producción.
    ...(process.env.CSP_REPORT_URI ? [`report-uri ${process.env.CSP_REPORT_URI}`] : []),
  ].join('; ');
}

/** Nonce único por respuesta: el replay del nonce de una respuesta anterior no sirve (cada documento trae el suyo). */
export function generateNonce(): string {
  // btoa (no Buffer): el proxy corre en el runtime edge de Vercel
  return btoa(crypto.randomUUID());
}
