// ============================================
// PROXY (antes middleware) - Rate Limit Global API + CORS restrictivo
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
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rate-limit';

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
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, X-Telegram-Init-Data',
};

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
  const isPreflight = request.method === 'OPTIONS';

  // ---------- CORS: evaluar el Origin de TODA request /api ----------
  const origin = request.headers.get('origin');
  let corsAllowed = false;
  if (origin) {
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
  if (isPreflight) {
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

  // ---------- Rate limit global por IP ----------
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

  // Pass-through con política documentada: permite verificar
  // (humans y monitoreo) que el proxy está activo en cada entorno
  const response = NextResponse.next();
  response.headers.set('X-RateLimit-Policy', `${MAX_REQUESTS}/${WINDOW_MS / 1000}s`);
  if (origin && corsAllowed) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Vary', 'Origin');
    for (const [k, v] of Object.entries(CORS_HEADERS)) response.headers.set(k, v);
  }
  return response;
}

// Solo rutas API: el contenido estático y las páginas no
// consumen la cuota (la CDN los sirve sin proxy)
export const config = {
  matcher: '/api/:path*',
};
