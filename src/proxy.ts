// ============================================
// PROXY (antes middleware) - Rate Limit Global API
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
// exacta; para cuotas estrictas se usaría Upstash/Redis en
// una fase posterior.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rate-limit';

const WINDOW_MS = 60 * 1000; // 60 segundos
const MAX_REQUESTS = 300; // por IP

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
  // Los preflights CORS (OPTIONS) no consumen cuota: la APK de
  // Capacitor (origin https://localhost) emite uno por llamada
  const isPreflight = request.method === 'OPTIONS';
  if (isPreflight) {
    return NextResponse.next();
  }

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
  return response;
}

// Solo rutas API: el contenido estático y las páginas no
// consumen la cuota (la CDN los sirve sin proxy)
export const config = {
  matcher: '/api/:path*',
};
