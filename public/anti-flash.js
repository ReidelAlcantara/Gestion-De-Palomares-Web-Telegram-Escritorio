// ============================================
// ANTI-FLASH DEL LAYOUT — PalomaGest
// v4.16.0 (PG-12, plan fase 2 §3.2)
// ============================================
// Migrado de los DOS scripts inline que vivían en src/app/layout.tsx
// (la causa por la que script-src mantenía 'unsafe-inline' desde la
// Fase 1). Como archivo externo bloqueante queda cubierto por el nonce
// que el middleware estampa en los scripts que Next inyecta en <head>
// — sin 'unsafe-inline' y sobrevive a cualquier cambio del mecanismo
// de nonce (§3.2.2, opción preferida del plan).
//
// 1. qvapay-noflash (F2): si el puente de QvaPay ya existe, ocultamos
//    nuestra barra ANTES del primer render (la clase también la gestiona
//    QvaPayProvider, pero su effect corre tras la hidratación).
// 2. platform-web-noflash (sesión 22): clase `platform-web` SOLO en
//    navegador/PWA (sin puente QvaPay, sin Telegram WebApp, sin
//    Capacitor). El CSS de escritorio vive bajo esa clase; QvaPay /
//    Telegram / APK no cambian en absoluto. El Capacitor que inyecta
//    el APK también existe en el dev server web del APK, pero ahí la
//    clase es inofensiva (el contorno APK es móvil y no pisa las reglas
//    de min-width 1024px).
// ============================================
try { if (window.QvaPay) document.documentElement.classList.add('in-qvapay'); } catch (e) { /* best-effort */ }
try {
  if (
    !window.QvaPay &&
    !(window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData) &&
    !(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform())
  ) {
    document.documentElement.classList.add('platform-web');
  }
} catch (e) { /* best-effort */ }

// ============================================
// 3. Anti-flash del TEMA (v4.16.0, PG-12): la MISMA lógica del script
// inline de next-themes, replicada aquí. El ThemeProvider de
// next-themes (page.tsx, cliente) no puede leer el nonce del request
// (headers() es de servidor y rompería el export estático de la APK
// desde el layout), así que en enforce su script inline queda fuera de
// la política — este archivo (con nonce, beforeInteractive) aplica el
// tema ANTES del primer pintado en su lugar. Idempotente con el de
// next-themes: si ambos corren (report-only/legacy), el resultado es el
// mismo (misma clase aplicada dos veces).
// Réplica exacta de los args del ThemeProvider de page.tsx:
// attribute="class", storageKey="theme", defaultTheme="dark",
// enableSystem, colorScheme.
// ============================================
try {
  var theme = localStorage.getItem('theme') || 'dark';
  if (theme === 'system') {
    theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  var docEl = document.documentElement;
  docEl.classList.remove('light', 'dark');
  docEl.classList.add(theme);
  docEl.style.colorScheme = theme;
} catch (e) { /* best-effort */ }
