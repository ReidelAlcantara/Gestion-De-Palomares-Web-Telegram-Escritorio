# Plan Fase 1 — Sesiones propias: cookie HttpOnly + canje initData + App Links

> **Fecha:** 28 de noviembre de 2026 · **Estado:** ✅ COMPLETADO (B0–B6, cierre 2026-12-01 con v4.14.0)
> **Alcance:** hallazgos **PG-05, PG-06 y PG-10** de la auditoría 2026-11-28 (ítems 1, 2 y 6 de la Fase 1 del plan de la auditoría), pendientes acotados en el informe de remediación v4.9.0 (§5.1).
> **Base:** v4.9.0 (`36c7f4e`) · **Dictamen v4.9.0:** JWT con contrato estricto (PG-07), secreto separable (PG-08), revocación por `tokenVersion` y rate-limit atómico (PG-14) ya operativos — este plan construye sobre esa base.
> **Cierre (v4.14.0, B6):** dual-mode terminado — `extractUserId` solo acepta sesión propia opaca (cookie/Bearer); el JWT legacy solo se CANJEA en `/api/auth/refresh` (ventana de migración de APKs viejas); sin `#palomagest-token` en URLs (el retorno de Google llega por cookie + marcador no sensible); sin esquema `palomagest://` en el manifest (solo App Link verificado); initData a 24 h (solo canje/login).

---

## 1. Problema original (verificado en código a 28-11-2026)

| Canal | Cómo autenticaba | Riesgo (hallazgo) |
|---|---|---|
| Web / PWA / mini-app QvaPay | JWT HS256 de **30 días** en `localStorage` (`palomagest-web-token`), enviado como `Authorization: Bearer` (`src/lib/api.ts`) | **PG-05**: cualquier XSS lee y exfiltra el token; vida útil larga sin rotación |
| APK Android (Capacitor) | El login Google-redirect volvía con el JWT en el **fragment** `#palomagest-token=…` (`AuthProvider.consumeAuthHash`) y la web lo devolvía al shell nativo por **esquema personalizado** `palomagest://auth#palomagest-token=…` (`tryNativeReturn` → `appUrlOpen` → localStorage del shell) | **PG-10**: el esquema custom no es verificable (cualquier app puede registrarlo) y el JWT viaja completo en el deep link |
| Mini-app Telegram | `X-Telegram-Init-Data` en **cada** request, con ventana de frescura de **7 días** (`TELEGRAM_INITDATA_MAX_AGE_S`, `src/lib/telegram-initdata.ts`) | **PG-06**: la initData firmada es reutilizable hasta 7 días (la ventana era amplia por el bug real de webviews mantenidos vivos, v4.8.1) |

Restricción que la propia auditoría advertía y este plan respetó: **los tres canales + Google OAuth se migraron a la vez y de forma gradual** (dual-mode), nunca un big-bang.

## 2. Diseño objetivo

**Una sola credencial, dos transportes.**

- **Credencial:** token opaco de sesión de 32 bytes (base64url, sin puntos — distinguible del JWT legacy que lleva 2 puntos). El servidor guarda solo su **hash SHA-256**. Rotatorio, revocable por fila.
- **Transporte web** (navegador, PWA, mini-app QvaPay, webview de Telegram): cookie `__Host-palomagest-session` — **HttpOnly, Secure, SameSite=Lax, Path=/**. El JS nunca la toca.
- **Transporte nativo** (APK, shell en `https://localhost` sin cookies compartibles con el backend): el mismo token opaco en **almacenamiento seguro de Android** (Keystore) viajero como `Authorization: Bearer`.
- **TTL deslizante de 7 días** (se renueva al usarse) con **vencimiento absoluto de 30 días** y **rotación del secreto** en cada login y en cada `/api/auth/refresh`. Si un token ya rotado se re-presenta (**replay**), se revoca la familia completa (detección de robo).
- **Canje, no transporte:** ni el JWT ni el token opaco vuelven a viajar por URL, fragment o deep link. Los flujos cross-contexto (Google-redirect → APK, initData → sesión) canjean un **código de un solo uso (60 s)** emitido contra la sesión ya establecida en el servidor.

### 2.1 Modelo de datos (Prisma)

```prisma
model Session {
  id            String   @id            // hash SHA-256 del token opaco (nunca el token)
  userId        String
  user          User     @relation(fields: [userId], references: [id])
  familyId      String                  // grupo de rotación (login → familia nueva)
  kind          String                  // 'cookie' | 'native'
  platform      String                  // 'web' | 'qvapay' | 'android' | 'telegram'
  deviceLabel   String?                 // etiqueta visible para "sesiones activas" (futuro)
  createdAt     DateTime
  lastUsedAt    DateTime
  expiresAt     DateTime                // deslizante (now + 7d en cada uso)
  absoluteExpiresAt DateTime            // tope duro (createdAt + 30d)
  revokedAt     DateTime?
  replacedById  String?                 // (fila RETIRADA) id del token que la reemplazó — replay = presentar una fila con este campo
  retiredAt     DateTime?               // momento de la rotación (fila antigua)
  @@index([userId])
  @@index([familyId])
}
```

- `tokenVersion` (revocación global actual) **se mantiene**: `/api/auth/revoke-tokens` hace bump de `tv` **y** revoca todas las filas de `Session` del usuario. Doble defensa, cero migración rota.
- Cache en memoria (60 s, LRU con tope) para el lookup `tokenHash → userId`, de modo que el coste por request sea el mismo que el original.

### 2.2 Endpoints nuevos

| Endpoint | Método | Qué hace |
|---|---|---|
| `/api/auth/session` | GET | Valida la sesión (cookie o Bearer opaco) y devuelve el usuario (reemplazo gradual de `/api/auth/desktop/session`) |
| `/api/auth/refresh` | POST | Rota el token: valida el actual → emite uno nuevo (Set-Cookie o JSON), marca el anterior como rotado. **Ventana de migración (B6):** un JWT legacy SOLO se canjea aquí |
| `/api/auth/logout` | POST | Revoca la sesión actual (cookie: expiración + fila) |
| `/api/auth/telegram/exchange` | POST | **Canje initData → sesión propia.** Body `{ initData, intent: 'web'\|'native' }`. Valida la firma (fuente única `validateInitData`) y crea la sesión. `web` → Set-Cookie; `native` → `{ token, expiresAt }` |
| `/api/auth/link-code` | POST | Con sesión web válida emite `{ code, nonce, expiresIn: 60 }` de un solo uso, ligado a esa sesión |
| `/api/auth/exchange` | POST | **Canje código → token nativo.** Body `{ code, nonce }`. Un solo uso, 60 s, verifica eco de nonce y revoca el código al consumirlo |

`extractUserId` (src/lib/auth.ts) tras el teardown (B6): **solo** cookie opaca → Bearer opaco. El Bearer JWT legacy se canjea en `/api/auth/refresh`; la initData se canjea en `/api/auth/telegram/exchange`.

## 3. Bloques de trabajo

Cada bloque = 1 PR → CI completo (typecheck + 672+ tests + lint + build + audit + e2e-flows) → merge → deploy Vercel. Los bloques B4/B5 añadieron release APK. Es el mismo flujo de la remediación v4.9.0.

### B0 — Prerrequisito: `AUTH_JWT_SECRET` en Vercel (operativo, sin código) — ✅ completado

El código v4.9.0 ya separa el dominio criptográfico (`AUTH_JWT_SECRET || LICENSE_SECRET_SEED`), pero **en Vercel aún no estaba configurada** — hoy firman las sesiones con el respaldo de licencias. Sin esto, la fase 1 no puede arrancar (las sesiones nuevas exigen secreto propio y fuerte).

Secuencia sin desconectar a nadie (misma guía de `.env.example`):

1. Dashboard Vercel → Proyecto `gestion-de-palomares-web-telegram-escritorio` → Settings → Environment Variables.
2. Crear `AUTH_JWT_SECRET` (entornos **Production** y **Preview**) con **el mismo valor actual de `LICENSE_SECRET_SEED`** (revelarlo y copiarlo) → migración sin corte: nadie pierde sesión ni licencia.
3. Redesplegar producción (Deployments → ⋯ → Redeploy) para que el runtime tome la variable.
4. Rotación posterior (opcional, ventana tranquila): `openssl rand -base64 48` → actualizar **solo** `AUTH_JWT_SECRET` → redeploy. Corte acotado: los usuarios web re-inician sesión; **las licencias no se tocan** (siguen con `LICENSE_SECRET_SEED`).

Verificación: con el secreto fuerte configurado, la alerta runtime `[AUTH] El secreto de firma JWT es débil…` no debe aparecer en los logs de un cold start.

### B1 — Núcleo de sesiones (modelo + lib + endpoints) · est. 1 día — ✅ completado (v4.10.0, PR #3)

- `prisma/schema.prisma`: modelo `Session` + migración (`20261129…_sessions`).
- `src/lib/session.ts` (nuevo): `hashToken`, `createSession`, `validateSession` (deslizante + absoluto + revocado), `rotateSession` (estado de rotación en la fila RETIRADA; replay → revocación de la familia), `revokeAllForUser`, `revokeFamily`. Todo con `$transaction` + `pg_advisory_xact_lock` por familia en la rotación.
- Endpoints de la tabla §2.2 + rate-limit con el limiter **atómico de BD** (`dbCheckRateLimit`).
- `src/lib/auth.ts`: `extractUserId` con la cadena de métodos y el cache LRU.
- Tests unitarios: creación/validación/rotación/replay/revocación/TTL deslizante vs absoluto (~15).
- **No cambió ningún consumidor**: el Bearer JWT legacy siguió siendo el método activo; las rutas nuevas quedaron detrás de feature flag de respuesta (`sessionMode`).

### B2 — Cookie HttpOnly en web/QvaPay · est. 1 día — ✅ completado (v4.10.0, PR #5)

- Rutas emisoras: además del `token` en el body (compatibilidad), **Set-Cookie `__Host-palomagest-session`** (HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=7d).
- `src/lib/api.ts`: en 401 con sesión tipo cookie → un único intento de `/api/auth/refresh` y reintento de la petición original (sin bucle: flag `retriedAuth`).
- `AuthProvider`: prioridad cookie — `GET /api/auth/session` primero; `localStorage` queda como legacy/migración.
- CSRF: SameSite=Lax + verificación de `Origin` (allowlist `gestiondepalomares.cu`) en las rutas mutantes con cookie (central en `extractAuthContext`).
- E2E flows: login Google y QvaPay en modo cookie (aserción de flags de la cookie, no legible por `document.cookie`).

### B3 — Canje initData → sesión (Telegram) · est. 0,5–1 día — ✅ completado (v4.11.0, PR #6)

- `/api/auth/telegram/exchange`: valida `initData` (ventana vigente) → upsert de usuario → sesión `platform:'telegram'`.
- `TelegramProvider`/`AuthProvider`: UN canje automático al arrancar si no hay sesión y la elección no es `logged-out`; el logout explícito se PRESERVA.
- La initData dejó de viajar en cada request: la ventana pasó a importar solo en el momento del canje.
- E2E flows: canje OK, initData inválida → 401 con `reason`, sesión expirada → re-canje con initData fresca.

### B4 — App Links verificados + código temporal (web) · est. 1 día — ✅ completado (v4.12.0, PR #7)

- `public/.well-known/assetlinks.json` (servido por el origen, sin redirects) con la huella pública del keystore v2 (`2F:16:CA:…:7F:2A`).
- `/api/auth/link-code` + `/api/auth/exchange`: código de un solo uso (60 s) ligado a la sesión web + nonce generado por el shell; el JWT **nunca** volvió a viajar por URL.
- Sustitución de `tryNativeReturn`: retorno al shell por App Link `https://gestiondepalomares.cu/auth/complete?code=…&nonce=…`; el esquema custom se conservó como fallback durante 2 versiones de APK (adopción).
- `AndroidManifest.xml`: `intent-filter` con `android:autoVerify="true"` para `https://gestiondepalomares.cu/auth` (activado con la release APK de B5).
- E2E smoke: `GET /.well-known/assetlinks.json` → 200, JSON con la huella correcta.
- Matriz de prueba manual: `docs/fase1-pasos-manuales.md` §6.

### B5 — APK: almacenamiento seguro + migración del token legacy · est. 1 día + release APK — ✅ completado (v4.13.0, PR #8)

- Almacenamiento del token opaco con cifrado a nivel de dispositivo (Keystore): **`capacitor-secure-storage-plugin@0.14.2`** (decisión de dependencia documentada: `@capacitor-community/secure-storage` NO existe en npm; equivalente Keystore-backed compatible con Capacitor 8).
- Migración transparente: primer arranque con token legacy en localStorage → canje silencioso por `/api/auth/refresh` (legacy→opaco) → wipe del localStorage y escritura al almacenamiento seguro.
- `appUrlOpen` maneja la URL `https://…/auth/complete?code=…` además del esquema legacy.
- Release APK v4.13.0 publicada por el pipeline de PalomaGest-APK (firmada, digest verificado por `/api/release` — PG-15).

### B6 — Teardown y endurecimiento final · est. 0,5 día — ✅ completado (v4.14.0)

- **Retiro del flujo `#palomagest-token` (hash)**: el callback de Google YA NO emite JWT por URL — la sesión vuelve SOLO como cookie HttpOnly. El redirect lleva un marcador no sensible (`#auth-return=google`) que fuerza la plataforma `web` del arranque (la cookie es ilegible para `detectPlatform`) y el eco validado del `?shell-nonce=…` para el webview de la APK (con esto también quedó resuelto un hueco de B4: el callback no preservaba el nonce al redirigir a `/`, por lo que el App Link nunca veía el nonce en producción y el retorno caía siempre al fallback legacy). El arranque del webview, con la cookie ya activa, pide UN link-code y navega al App Link — si falla, la sesión queda como web en el webview (reintento desde el shell).
- **Retiro del esquema `palomagest://`**: eliminado el `intent-filter` del manifest (tras las versiones v4.12.0/v4.13.0 con dual soporte) y la rama legacy de `appUrlOpen`. El retorno del login SOLO entra por el App Link verificado. Para entrar con Google desde la APK se requiere APK ≥ 4.12.0 (las anteriores se actualizan solas vía `/api/release`, que no requiere sesión).
- **`TELEGRAM_INITDATA_MAX_AGE_S`: 7 días → 24 h** (la initData solo se usa en el canje/login; el caso del webview vivo queda cubierto por la sesión deslizante de 7 días — el usuario solo re-canjea al reabrir desde el bot, que trae initData fresca). Parámetro conservado para ajuste fino con los logs de `reason:'expired'`.
- **`extractUserId`: retiro del Bearer JWT legacy** (solo opaco + initData del canje). El contrato estricto de `verifyJWT` (PG-07) se mantiene para validar los JWT durante toda la ventana de migración: `/api/auth/refresh` canjea legacy→opaco (con comprobación de `tokenVersion`). Los emisores devuelven el token OPACO en el body (transporte alternativo), no el JWT. Con esto **termina el dual-mode**.
- **Smoke diario**: aserción de que `/api/auth/refresh` sin sesión → 401 (nueva aserción del humo de producción) y que la cookie de una sesión nueva no es legible desde JS (flows de B2).

## 4. Cronograma y entregables

| Versión | Bloques | Entregable | Estado |
|---|---|---|---|
| v4.10.0 | B0 (ops) + B1 + B2 | Núcleo de sesiones + cookie en web/QvaPay (dual-mode con Bearer legacy) | ✅ 2026-11-29 (PR #3, #5) |
| v4.11.0 | B3 + B4 (parte web: assetlinks + link-code) | Canje initData + App Links servidos; APK aún con Bearer | ✅ 2026-11-29 (PR #6, #7) |
| v4.12.0 (APK) | B4 (manifest) + B5 (parte web del flujo) | APK con manifest App Links publicado; assetlinks servido | ✅ 2026-11-29 (PR #7) |
| v4.13.0 (APK) | B5 (completo) | APK con storage seguro (Keystore) + migración legacy | ✅ 2026-11-30 (PR #8) |
| v4.14.0 | B6 | Teardown: sin JWT en URLs, sin esquema custom, initData 24 h, fin del dual-mode | ✅ 2026-12-01 |

**Criterios de salida de la Fase 1 de la auditoría** — ✅ CERRADOS con v4.14.0:

- **Sesiones con expiración y revocación controladas por el servidor** ✅ — credencial opaca (hash en BD) con TTL deslizante 7 d / absoluto 30 d, rotación por familia con detección de replay, revocación por fila (`logout`, `revoke-tokens`) y por usuario; el cliente no controla la vida de ninguna credencial.
- **initData no reutilizable indefinidamente** ✅ — canje único (`/api/auth/telegram/exchange`, PG-06) + ventana de **24 h** (B6); el per-request `X-Telegram-Init-Data` quedó retirado de la cadena de autenticación.
- **Deep link verificado sin transporte de credenciales por URL** ✅ — App Link verificado (assetlinks.json + autoVerify) con código de un solo uso (60 s) y eco de nonce; sin `#palomagest-token` en ningún URL (B6) y sin esquema custom en el manifest.
- Los otros criterios — JWT estricto, rate limits atómicos, step-up — quedaron cubiertos en v4.9.0.

Pendiente fuera de este plan (acordado con el dueño): **rotación de credenciales** (Vercel/GitHub/Neon) al cierre de todas las fases de remediación.

## 5. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| El webview de QvaPay no persiste cookies entre aperturas | El `/api/auth/telegram/exchange` y el login QvaPay devuelven también `{ token }` (el OPACO de la sesión desde B6) para `intent:'native'`/clientes sin cookie: mismo backend, dos transportes. Probado en el simulador (F7) antes del merge |
| Adopción fragmentada de la APK (usuarios en versiones viejas) | Dual-mode ≥2 versiones: Bearer JWT legacy + esquema `palomagest://` activos hasta B6 (v4.12.0/v4.13.0); telemetría por `Session.platform`. En B6: el JWT legacy sobreviviente sigue canjeándose en `/api/auth/refresh` (migración transparente al actualizar); el login con Google exige APK ≥ 4.12.0, que el auto-update entrega sin sesión |
| Rotación concurrente (dos pestañas refrescan a la vez) | `pg_advisory_xact_lock` por familia — patrón ya probado en sync-push (PG-01) |
| Cold start de Neon en cada validación | Lookup por PK (hash) + cache LRU 60 s idéntico al original de `tokenVersion` |
| Flujo Google-redirect cambia de contrato | El `token` del body se mantuvo durante toda la migración; B6 lo sustituye por el token opaco de la MISMA sesión (transporte alternativo, no un regreso del JWT) |
| `__Host-` prefix exige HTTPS + Path=/ + sin Domain | Cumplido en producción (gestiondepalomares.cu, Vercel TLS); documentado en el PR |

## 6. Fuera de alcance (explícito)

- Reautenticación de segundo canal para step-up (la app no tiene contraseñas; ya documentado en PG-09/PG-25 como confirmación de presencia).
- Resolución campo a campo de conflictos de sync (PG-04) y CSP con nonce (PG-12) — fases 2-4.
- Actualización de React 19.2.9+/matriz RSC (sección 6 de la auditoría) — ventana de mantenimiento aparte.
