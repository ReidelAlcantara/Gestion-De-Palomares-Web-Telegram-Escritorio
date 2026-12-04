// ============================================
// PROXY (antes middleware) - Rate Limit Global API + CORS restrictivo
// + CSP con nonce por respuesta (v4.16.0)
// ============================================
// Fase 2 (auditoría): protección de capa 7 contra floods y
// clientes descontrolados, ANTES de ejecutar cualquier route
// handler (los de Fase 0 requieren auth, pero el coste CPU/BD
// de validar y responder 401 sigue existiendo; aquí se corta
// antes a los abusadores).
//
// Límite: 300 requests / 60 s por IP (incluye APK WebView,
// que emite preflight OPTIONS por request — excluidos del
// conteo). Generoso para uso legítimo, incluso tras CGNAT de
// ETECSA (varios usuarios compartiendo IP).
//
// Limitación conocida: contador en memoria por instancia
// (serverless). Es un umbral de protección, no una cuota
// exacta; los endpoints sensibles usan dbCheckRateLimit (BD,
// v4.3.3).
//
// v4.3.3 (P1-13 del informe de auditoría 2026-11-23): CORS.
// Antes la API respondía `Access-Control-Allow-Origin: *` desde
// next.config.ts — cualquier web podía leer respuestas con un
// token robado. Ahora el origen se valida contra una ALLOWLIST de
// las plataformas reales del producto:
//   - Web/PWA/TG-WebApp/QvaPay-WebApp: same-origin (la app se sirve
//     del mismo dominio que su /api) — sin CORS.
//   - APK Capacitor (androidScheme https): origen https://localhost.
//   - Previews de Vercel: *.vercel.app · Dominio propio: .cu (+ www).
//   - Dev local: localhost/127.0.0.1 en cualquier puerto.
// Ampliable sin tocar código con CORS_EXTRA_ORIGINS (comas; admite
// "*.dominio.com" y orígenes exactos). Orígenes desconocidos: sin
// headers CORS (el navegador los bloquea) + console.warn para
// detectar plataformas que falten. El origen 'null' (iframes
// sandboxed / file://) se rechaza: bypass conocido de CORS.
//
// v4.16.0 (PG-12, plan fase 2 §3.1): CSP CON NONCE POR RESPUESTA.
// El proxy se EXTIENDE a las rutas de DOCUMENTO (antes solo /api):
// genera un nonce por respuesta, lo publica en el request (x-nonce +
// CSP del request — el mecanismo documentado del App Router para que
// Next lo estampe en SUS scripts) y aplica el rollout de dos fases
// (CSP_MODE: report-only por defecto → enforce). Las políticas viven
// en src/lib/csp.ts (la CSP se retiró de next.config.ts: dos CSP se
// aplican por intersección y una segunda solo puede endurecer en
// falso). El rate-limit y el CORS siguen EXACTAMENTE igual, acotados
// a las rutas /api (los documentos no consumen cuota — como siempre).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { generateNonce, legacyCsp, strictCsp } from '@/lib/csp';

const WINDOW_MS = 60 * 1000; // 60 segundos
const MAX_REQUESTS = 300; // por IP

// ---------- CORS: allowlist ----------
const ALLOWED_ORIGIN_EXACT = new Set([
  'https://gestiondepalomares.cu',
  'https://www.gestiondepalomares.cu',
  'https://localhost', // APK Capacitor (androidScheme: 'https')
  'capacitor://localhost', // variantes de Capacitor con scheme propio
  'https://t.me',
  'https://web.telegram.org',
  'https://qvapay.com',
]);

const ALLOWED_ORIGIN_PATTERNS: RegExp[] = [
  /^https?:\/\/localhost(:\d+)?$/, // dev + APK con puerto
  /^https?:\/\/127\.0\.0\.1(:\d+)?$/, // dev
  /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.vercel\.app$/i, // previews/alias
  /^https:\/\/[a-z0-9-]+\.telegram\.org$/i, // clientes web de Telegram
  /^https:\/\/[a-z0-9-]+\.qvapay\.com$/i, // mini-app de QvaPay
];

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,PATCH,OPTIONS',
  'Access-Control-Allow-Headers':
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, X-Telegram-Init-Data, X-Palomagest-Platform',
};

// v4.25.1 (fix auth APK): PARIDAD CLIENTE ↔ CORS. El cliente SIEMPRE envía
// X-Palomagest-Platform (apiFetch lo adjunta en TODA llamada para la
// telemetría de plataforma que consume /api/feedback, desde v4.8.1). El
// WebView de la APK corre en el origen https://localhost (androidScheme
// https de Capacitor) y llama a la API CROSS-ORIGIN: cada petición dispara
// un preflight OPTIONS y el navegador exige que TODA cabecera solicitada
// figure en Access-Control-Allow-Headers. La cabecera faltaba de la lista
// desde la fase 1 de sesiones → el WebView rechazaba el preflight → TODO
// apiFetch fallaba dentro de la APK con "Error de conexión": el login con
// Telegram moría en el primer POST (start del código) y el de Google moría
// al validar la sesión tras el App Link de retorno; el canal web no se veía
// afectado (same-origin, sin preflight). La lista de cabeceras del cliente
// vive aquí como fuente única para el test de paridad del proxy
// (csp-middleware.test.ts) — si apiFetch gana una cabecera nueva, el test
// obliga a tocar esta lista a la vez.
export const CLIENT_SENT_HEADERS = [
  'Authorization',
  'Content-Type',
  'X-Telegram-Init-Data',
  'X-Palomagest-Platform',
] as const;

/** Orígenes extra de la env CORS_EXTRA_ORIGINS (exactos o *.dominio). */
function extraOriginAllowed(origin: string): boolean {
  const raw = process.env.CORS_EXTRA_ORIGINS;
  if (!raw) return false;
  // Normalizar una vez: minúsculas, sin barra final — la comparación
  // nunca debe depender del casing o formato que envíe el cliente
  // (PG-29, auditoría 2026-11-28).
  const normalized = origin.trim().toLowerCase().replace(/\/+$/, '');
  if (!normalized) return false;
  for (const part of raw.split(',')) {
    const entry = part.trim().toLowerCase();
    if (!entry) continue;
    if (entry.startsWith('*.')) {
      // "*.dominio.com" → subdominios Y el dominio raíz. v4.9.0 (PG-29):
      // ANTES solo "endsWith('.dominio.com')" excluía al raíz exacto
      // (https://dominio.com) pese a que el comentario prometía lo
      // contrario — el wildcard ahora también casa el dominio pelado.
      const domain = entry.slice(2); // "dominio.com"
      if (normalized === `https://${domain}` || normalized === `http://${domain}`) return true;
      if (normalized.endsWith(`.${domain}`)) {
        // …y el esquema debe seguir siendo http(s)://algo.dominio.com
        return /^https?:\/\/[^/]+\.[^/]+$/.test(normalized);
      }
    } else if (entry === normalized) {
      return true;
    }
  }
  return false;
}

function isAllowedOrigin(origin: string): boolean {
  if (origin === 'null') return false; // iframes sandboxed / file://
  return (
    ALLOWED_ORIGIN_EXACT.has(origin) ||
    ALLOWED_ORIGIN_PATTERNS.some((re) => re.test(origin)) ||
    extraOriginAllowed(origin)
  );
}

function getClientIP(request: NextRequest): string {
  // OJO: Vercel AÑADE la IP real del cliente al FINAL de
  // x-forwarded-for (las entradas previas pueden venir
  // falsificadas por el cliente). La entrada FIABLE es la
  // ÚLTIMA — usar la primera permitiría rotar IPs falsas
  // para bypassear el límite.
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const entries = forwarded.split(',').map((s) => s.trim()).filter(Boolean);
    if (entries.length > 0) return entries[entries.length - 1];
  }
  return request.headers.get('x-real-ip') ?? 'unknown';
}

export default function proxy(request: NextRequest) {
  // ---------- v4.16.0 (PG-12): CSP con nonce en TODA respuesta ----------
  // Documentos y API por igual (el header en JSON es inofensivo): el nonce
  // viaja al request para que Next lo estampe en sus scripts, y el rollout
  // (report-only default → enforce) decide qué política se aplica.
  const nonce = generateNonce();
  const strict = strictCsp(nonce);

  // La CSP del REQUEST es la que Next parsea para estampar el nonce en SUS
  // scripts; x-nonce la expone también a los server components.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('content-security-policy', strict);

  // ---------- CORS: evaluar el Origin (solo rutas /api) ----------
  const isApiPath = request.nextUrl.pathname.startsWith('/api/');
  const isPreflight = request.method === 'OPTIONS';

  const origin = request.headers.get('origin');
  let corsAllowed = false;
  if (origin && isApiPath) {
    // Same-origin (la propia web/PWA/TG mini-app): CORS no aplica y no
    // hace falta responder headers (el navegador no los exige)
    try {
      corsAllowed = new URL(origin).host === request.headers.get('host');
    } catch {
      corsAllowed = false; // origin malformado → tratar como no permitido
    }
    if (!corsAllowed) {
      corsAllowed = isAllowedOrigin(origin);
      if (!corsAllowed) {
        // Observabilidad: ver en logs de Vercel qué origen quedó fuera
        // para decidir si ampliar la allowlist (o CORS_EXTRA_ORIGINS)
        console.warn(`[CORS] Origen no permitido: ${origin} (${request.method} ${request.nextUrl.pathname})`);
      }
    }
  }

  // Preflight de un origen NO permitido: cortar ya (403, sin cuota)
  if (isPreflight && isApiPath) {
    if (origin && !corsAllowed) {
      return new NextResponse(null, { status: 403 });
    }
    // Preflight permitido (o sin Origin): 204 con los headers CORS —
    // no consume cuota: la APK de Capacitor emite uno por llamada
    const preflight = new NextResponse(null, { status: 204 });
    if (origin && corsAllowed) {
      preflight.headers.set('Access-Control-Allow-Origin', origin);
      preflight.headers.set('Vary', 'Origin');
      for (const [k, v] of Object.entries(CORS_HEADERS)) preflight.headers.set(k, v);
    }
    return preflight;
  }

  // ---------- Rate limit global por IP (solo rutas /api) ----------
  if (isApiPath) {
    const ip = getClientIP(request);
    const result = checkRateLimit(`global:${ip}`, MAX_REQUESTS, WINDOW_MS);

    if (!result.allowed) {
      const retryAfter = result.retryAfter ?? 60;
      console.warn(`[PROXY] Rate limit global superado para IP ${ip}`);
      return NextResponse.json(
        { error: 'Demasiadas solicitudes. Espera antes de reintentar.' },
        {
          status: 429,
          headers: {
            'Retry-After': String(retryAfter),
            'X-RateLimit-Limit': String(MAX_REQUESTS),
            'X-RateLimit-Remaining': '0',
          },
        }
      );
    }
  }

  // Pass-through con política documentada: permite verificar
  // (humans y monitoreo) que el proxy está activo en cada entorno.
  // El request del pass-through lleva los headers con el nonce (arriba).
  const response = NextResponse.next({ request: { headers: requestHeaders } });

  if (isApiPath) {
    response.headers.set('X-RateLimit-Policy', `${MAX_REQUESTS}/${WINDOW_MS / 1000}s`);
  }
  if (origin && corsAllowed) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Vary', 'Origin');
    for (const [k, v] of Object.entries(CORS_HEADERS)) response.headers.set(k, v);
  }

  // ---------- CSP: rollout de dos fases (§3.3) ----------
  // Default report-only — sin CSP_MODE configurado, producción JAMÁS queda
  // con la estricta aplicada sin observación previa (fail-safe).
  if (process.env.CSP_MODE === 'enforce') {
    // Enforce: SOLO la estricta (la legacy desaparece del todo).
    response.headers.set('content-security-policy', strict);
  } else {
    // Report-only: la estricta se OBSERVA (Report-Only header) mientras la
    // legacy sigue aplicada — ni rota ni desprotege producción.
    response.headers.set('content-security-policy-report-only', strict);
    response.headers.set('content-security-policy', legacyCsp());
  }
  return response;
}

// v4.16.0 (PG-12): el proxy cubre TODAS las rutas MENOS los assets
// estáticos — antes solo /api. El rate-limit y el CORS siguen acotados a
// /api dentro del proxy (los documentos no consumen cuota, como siempre);
// los estáticos no pasan por aquí (la CDN los sirve): su CSP es
// irrelevante (no son documentos) y el nonce no aplica.
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|webm)).*)'],
};
