# F7 — Auditoría de seguridad (pruebas integrales)

> **Fase 7 del plan QvaPay** (`docs/plan-qvapay-miniapps.md` §7-F7, ítem
> "Auditoría de seguridad"). Ejecutada el **2026-11-09** por GLM 5.3 con
> revisión del orquestador. Método: verificación automatizada sobre el
> árbol `src/` del commit de F7 + revisión manual de las rutas críticas.

---

## 1. Resumen ejecutivo

| Área | Veredicto | Detalle |
|---|---|---|
| Secretos solo en servidor | ✅ | §2 |
| Firmas en tiempo constante | ✅ | §3 |
| Rate limits | ✅ | §4 |
| Idempotencia de pagos | ✅ | §5 |
| JWT: firma + expiración + revocación | ✅ | §6 |
| Webhook QvaPay: cuerpo crudo + ventana temporal | ✅ | §7 |
| init_data: firma + app_uuid + frescura + nonce | ✅ | §8 |
| CSP y cabeceras | ✅ (1 observación) | §9 |
| Higiene del repo | ✅ | §10 |
| Hallazgo corregido durante F7 | 🔧 | §11 |

---

## 2. Secretos solo en servidor

**Comprobación automatizada** (rg sobre `src/`):

- `QVAPAY_APP_SECRET` / `app-secret` aparecen **solo** en:
  `src/lib/qvapay.ts` (núcleo server-only), las rutas
  `/api/auth/qvapay`, `/api/license/qvapay-payment` y
  `/api/webhooks/qvapay`, y sus tests. **Ningún** archivo con
  `'use client'` los referencia.
- `src/lib/qvapay.ts` está documentado como server-only y **no lo
  importa ningún componente de cliente** (verificado por rg).
- Variables `NEXT_PUBLIC_*` presentes en el cliente (todas públicas por
  diseño): `NEXT_PUBLIC_APP_URL` (URL pública), `NEXT_PUBLIC_SENTRY_DSN`
  (DSN público por definición de Sentry), `NEXT_PUBLIC_GOOGLE_CLIENT_ID`
  (client ID OAuth, público por diseño de Google). **Ningún secreto**
  bajo prefijo `NEXT_PUBLIC`.
- El `app-secret` se lee **por llamada** (sin estado en módulo), lo que
  además lo hace testable — decisión de F1 conservada.
- En el arranque E2E (`scripts/run-e2e-flows.sh`) el servidor local usa
  envs dummy; el hermetismo de los tests garantiza que ninguna ruta real
  con BD se ejecuta desde los flujos.

## 3. Comparaciones en tiempo constante

`crypto.timingSafeEqual` se usa en los tres puntos donde se comparan
firmas/secretos:

| Archivo | Comparación |
|---|---|
| `src/lib/qvapay.ts` | HMAC del `init_data` de QvaPay y HMAC del webhook (contra cuerpo crudo) |
| `src/lib/auth.ts` | Comparación interna de tokens de sesión |
| `src/app/api/webhooks/telegram/route.ts` | HMAC del webhook de Telegram |

No se encontró ninguna comparación de secretos con `===`/`!=`.

## 4. Rate limits

Rutas con rate limit específico además del proxy global (300/60 s):

- `POST /api/auth/qvapay` (login mini-app)
- `POST /api/auth/qvapay-link/start|status|confirm` (F5 — incluido el
  polling ligero de `status`, que por diseño no dispara el límite global:
  ~171 llamadas por código de 10 min)
- `POST /api/auth/google` y `/api/auth/google/callback`
- `POST /api/auth/telegram`, `/api/auth/setup`, `/api/auth/revoke-tokens`
- `POST /api/license/qvapay-payment` y `/status` (throttle 10 s de la
  consulta a QvaPay — deuda F4 cerrada)
- `POST /api/license/stars-payment`, `/api/license/validate`
- `POST /api/upload`

El humo diario de producción (job `e2e` del CI) vigila que el proxy
global no corte ráfagas legítimas (40 requests → 0 falsos 429).

## 5. Idempotencia de pagos

- **QvaPay**: idempotencia **global** por `transaction_uuid` —
  `License.notes = 'qvapay_charge:<uuid>'` + tabla `qvapay_charges` con
  canje atómico (`claimQvaPayCharge`, migración 7 de F5). Reintento
  tardío del webhook no re-activa ni extiende (probado en vivo en F5).
- **Telegram Stars**: mismo patrón `stars_charge:<charge_id>` en el
  webhook de Telegram.
- Ambos caminos comparten `activateQvaPayLicense()` /
  `qvapay-license-server.ts` con **herencia de extensión**
  (`max(vence, hoy) + 365 d`).

## 6. JWT de sesión (web / APK / mini-app QvaPay / Telegram-QvaPay)

- Firma HMAC con `LICENSE_SECRET_SEED` (solo servidor).
- `extractUserId()` valida **firma + expiración + tokenVersion (tv)**
  contra BD (auditoría M3 de v4.2.0): un token revocado
  (`revoke-tokens`) deja de funcionar de inmediato.
- Los JWT antiguos sin `tv` se tratan como 0 (migración suave): las
  APKs antiguas con sesión Google activa **no se rompen** (criterio F6).
- 401 en cualquier llamada (apiFetch) → `clearWebSession()` + evento
  `palomagest-unauthorized` → logout en el AuthProvider.

## 7. Webhook de QvaPay (`/api/webhooks/qvapay`)

- Firma HMAC-SHA256 sobre el **cuerpo crudo** (`request.text()`, nunca
  re-serializado).
- `x-qvapay-timestamp` obligatorio con ventana **≤ 5 min**
  (anti-replay, fail-closed si ausente).
- Sin `QVAPAY_APP_SECRET` configurado → **401 inmediato** sin tocar BD
  (verificado en vivo en producción en F1 y diariamente por el humo).
- `status ≠ 'paid'` ignorado; importe ≠ 1.00 qUSD no activa;
  `remote_id` inexistente se asume (auditoría) sin activar.

## 8. init_data de la mini-app (`verifyQvaPayInitData`)

Algoritmo oficial exacto: orden alfabético + `\n` +
`secret_key = HMAC_SHA256("QvaPayMiniApp", app-secret)` + comparación
timing-safe + `app_uuid` esperado (anti-spoofing) + `auth_date ≤ 24 h`
+ **registro de nonce** anti-replay en memoria por instancia (poda
perezosa). Fail-closed ante cualquier entrada malformada.

## 9. CSP y cabeceras

- `Content-Security-Policy` con `default-src 'self'`, allow-list
  estricta para `script-src` (telegram.org, accounts.google.com,
  qvapay.com), `frame-ancestors` (self + Telegram + QvaPay),
  `img-src` con avatars de QvaPay. HSTS, `X-Content-Type-Options:
  nosniff`, `Referrer-Policy` — todo vigilado por el humo diario.
- **Observación (aceptada)**: `script-src` incluye `'unsafe-inline'`.
  Es un compromiso consciente heredado del framework (Next.js inyecta
  scripts inline de hidratación sin nonce; usar nonces requeriría
  middleware CSP dinámico). El riesgo se mitiga porque solo se
  permiten además 3 orígenes externos de confianza y `object-src` queda
  restringido. Se deja como mejora futura opcional (CSP con nonce por
  request) si QvaPay alguna vez lo exige.
- `sdk-sim.js` de QvaPay se aborta en los E2E de flujos: los tests
  no dependen de orígenes externos (hermetismo).

## 10. Higiene del repo

- `git ls-files` no contiene `.env*` (solo `.env.example` con
  placeholders) ni el directorio `work/` (credenciales temporales de
  sesión, en `.gitignore`).
- Tokens de GitHub/Vercel/Neon y credenciales QvaPay viven solo en el
  entorno del proceso de desarrollo, nunca en el repo ni en docs
  (regla vigente; el orquestador los revoca al final).

## 11. Hallazgo corregido durante F7 (E2E)

El test E2E *"retorno del modo redirect (#palomagest-token)"* expuso un
**bug real de v4.2.0** en `AuthProvider`:

1. `detectPlatform()` se ejecutaba **antes** de consumir el hash
   `#palomagest-token=…` → en un navegador **sin sesión previa** la
   plataforma se detectaba como `browser` y la rama `web` (que consume
   el hash) nunca corría: el usuario volvía de Google **sin sesión**,
   cayendo en un bucle silencioso en el landing.
2. Aun consumiendo el hash, se exigía `palomagest-web-user` en
   localStorage (que no existe en la primera sesión de un dispositivo):
   el JWT recién emitido se descartaba.

**Corregido** en F7 (commit de esta fase): el hash se consume ahora
antes de detectar plataforma; el retorno sin copia local valida contra
`/api/auth/desktop/session` y **persiste** el usuario; si la validación
no puede hacerse por estar sin red, el JWT **se conserva** para el
próximo arranque (antes se hacía logout y se perdía el login). Cubierto
por 3 tests E2E (retorno válido, token muerto, recarga normal).

## 12. Conclusión

No se encontraron vulnerabilidades nuevas abiertas. La superficie de
pago/autenticación mantiene las garantías de F1–F6 (fail-closed,
timing-safe, idempotencia, revocación) y F7 añade la red de seguridad
permanente de los **E2E de flujos en el CI** (job `e2e-flows` en cada
push/PR) junto al humo diario contra producción.
