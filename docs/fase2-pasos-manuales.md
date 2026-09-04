# Fase 2 — Pasos manuales del propietario

Fecha: 2026-09-04 · Estado del código: **completado y desplegado** (commits `6b915a4` → `c167b2a`, deployment `dpl_4f4uKD5ELb3VteK51HVFzQp3Vquw`)

Esta fase incluyó: revocación de JWT (`tokenVersion`), rate-limit global del proxy (300 req/60s por IP), Sentry opcional, 20 tests E2E contra producción y migración de BD aplicada.

Lo siguiente **solo puedes hacerlo tú**:

---

## 1. Sentry: observabilidad de errores (10 min) — el único paso "nuevo"

La instrumentación está completa y desplegada, pero **inactiva hasta que añadas el DSN**:

1. Crea la cuenta gratuita en [sentry.io](https://sentry.io) (plan Developer, sin tarjeta)
2. Crea un proyecto → plataforma **Next.js** → copia el DSN (`https://<clave>@oXXXXX.ingest.sentry.io/XXXXX`)
3. Vercel → tu proyecto → Settings → Environment Variables → añade **para Production**:
   - `SENTRY_DSN` = el DSN (parte servidor)
   - `NEXT_PUBLIC_SENTRY_DSN` = el mismo DSN (parte navegador; **recuerda: al ser NEXT_PUBLIC_ se "hornea" en el bundle — tras añadirla hay que hacer redeploy**)
4. Redeploy (Vercel → Deployments → Redeploy, o cualquier push)

Desde ese momento: errores de route handlers, server components y del navegador llegan a tu dashboard de Sentry. Sin DSN, cero overhead (el SDK se carga de forma perezosa solo si la variable existe).

Opcional (sourcemaps legibles): añade también `SENTRY_ORG`, `SENTRY_PROJECT` y `SENTRY_AUTH_TOKEN` (Settings → Auth Tokens en sentry.io) y quita el comentario del bloque `withSentry` en `next.config.ts`.

## 2. Recordatorios de Fase 1 pendientes

Si aún no los hiciste (ver `docs/fase1-pasos-manuales.md`):
- Secret `NEON_DATABASE_URL` en GitHub → activa el backup semanal de la BD
- Custodia de `keystore-backup/` (firma de APKs)
- BotFather: URL del bot → `https://gestiondepalomares.cu`
- Rotación de tokens (GitHub/Vercel/Neon) que circularon por chat

---

### Cómo funciona lo nuevo (para tu referencia)

**Revocación de sesiones** (`POST /api/auth/revoke-tokens`): si sospechas que alguien tiene tu sesión (token JWT), llama a este endpoint autenticado — invalida TODOS los JWT emitidos para tu usuario en menos de 60 segundos. Las sesiones por Telegram (initData) no se ven afectadas: se validan contra la BD en cada request.

**Límite global del proxy**: 300 requests/60s por IP en todas las rutas `/api/*`. Verificable: cada respuesta API incluye el header `x-ratelimit-policy: 300/60s`. Su alcance honesto:
- En runtime de instancia única corta exacto (verificado localmente: 299 OK + 41×429)
- En Vercel serverless el contador es por instancia → **best-effort** (defensa en profundidad, no cuota estricta). Los mismos límites por-IP de login/registro comparten esta limitación
- Cuota estricta real exigiría Redis compartido (Upstash free tier) — anotado como mejora futura, no es urgente para el volumen actual

**Monitoreo E2E diario**: cada día a las 06:30 UTC GitHub Actions ejecuta 20 tests contra producción (SPA carga, rutas públicas, los 401 de Fase 0, headers de seguridad, proxy activo, sin falsos 429). Recibirás el resultado en la pestaña Actions; si falla, algo regresó en producción.

**Fix adicional incluido**: `getClientIP` ahora toma la ÚLTIMA entrada de `X-Forwarded-For` (la que añade Vercel); antes un atacante podía rotar IPs falsificadas para evadir los límites de login/registro.
