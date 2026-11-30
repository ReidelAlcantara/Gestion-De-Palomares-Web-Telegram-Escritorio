# Plan Fase 1 — Sesiones propias: cookie HttpOnly + canje initData + App Links

> **Fecha:** 28 de noviembre de 2026 · **Estado:** aprobado para desarrollo
> **Alcance:** hallazgos **PG-05, PG-06 y PG-10** de la auditoría 2026-11-28 (ítems 1, 2 y 6 de la Fase 1 del plan de la auditoría), pendientes acotados en el informe de remediación v4.9.0 (§5.1).
> **Base:** v4.9.0 (`36c7f4e`) · **Dictamen v4.9.0:** JWT con contrato estricto (PG-07), secreto separable (PG-08), revocación por `tokenVersion` y rate-limit atómico (PG-14) ya operativos — este plan construye sobre esa base.

---

## 1. Problema actual (verificado en código)

| Canal | Cómo autentica hoy | Riesgo (hallazgo) |
|---|---|---|
| Web / PWA / mini-app QvaPay | JWT HS256 de **30 días** en `localStorage` (`palomagest-web-token`), enviado como `Authorization: Bearer` (`src/lib/api.ts`) | **PG-05**: cualquier XSS lee y exfiltra el token; vida útil larga sin rotación |
| APK Android (Capacitor) | El login Google-redirect vuelve con el JWT en el **fragment** `#palomagest-token=…` (`AuthProvider.consumeAuthHash`) y la web lo devuelve al shell nativo por **esquema personalizado** `palomagest://auth#palomagest-token=…` (`tryNativeReturn` → `appUrlOpen` → localStorage del shell) | **PG-10**: el esquema custom no es verificable (cualquier app puede registrarlo) y el JWT viaja completo en el deep link |
| Mini-app Telegram | `X-Telegram-Init-Data` en **cada** request, con ventana de frescura de **7 días** (`TELEGRAM_INITDATA_MAX_AGE_S`, `src/lib/telegram-initdata.ts`) | **PG-06**: la initData firmada es reutilizable hasta 7 días (la ventana es amplia por el bug real de webviews mantenidos vivos, v4.8.1) |

Restricción que la propia auditoría advierte y este plan respeta: **los tres canales + Google OAuth se migran a la vez y de forma gradual** (dual-mode), nunca un big-bang.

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
- Cache en memoria (60 s, LRU con tope — mismo patrón PG-28 de `auth.ts`) para el lookup `tokenHash → userId`, de modo que el coste por request sea el mismo que hoy.

### 2.2 Endpoints nuevos

| Endpoint | Método | Qué hace |
|---|---|---|
| `/api/auth/session` | GET | Valida la sesión (cookie o Bearer opaco) y devuelve el usuario (reemplaza gradualmente a `/api/auth/desktop/session`) |
| `/api/auth/refresh` | POST | Rota el token: valida el actual → emite uno nuevo (Set-Cookie o JSON), marca el anterior como rotado |
| `/api/auth/logout` | POST | Revoca la sesión actual (cookie: expiración + fila) |
| `/api/auth/telegram/exchange` | POST | **Canje initData → sesión propia.** Body `{ initData, intent: 'web'\|'native' }`. Valida la firma (fuente única `validateInitData`) y crea la sesión. `web` → Set-Cookie; `native` → `{ token, expiresAt }` |
| `/api/auth/link-code` | POST | Con sesión web válida emite `{ code, nonce, expiresIn: 60 }` de un solo uso, ligado a esa sesión |
| `/api/auth/exchange` | POST | **Canje código → token nativo.** Body `{ code, nonce }`. Un solo uso, 60 s, verifica eco de nonce y revoca el código al consumirlo |

`extractUserId` (src/lib/auth.ts) acepta en orden: cookie opaca → Bearer opaco → **Bearer JWT legacy (solo durante la migración)** → `X-Telegram-Init-Data` (legacy, se retira en B6).

## 3. Bloques de trabajo

Cada bloque = 1 PR → CI completo (typecheck + 672+ tests + lint + build + audit + e2e-flows) → merge → deploy Vercel. Los bloques B4/B5 añaden release APK. Es el mismo flujo de la remediación v4.9.0.

### B0 — Prerrequisito: `AUTH_JWT_SECRET` en Vercel (operativo, sin código)

El código v4.9.0 ya separa el dominio criptográfico (`AUTH_JWT_SECRET || LICENSE_SECRET_SEED`), pero **en Vercel aún no está configurada** — hoy firman las sesiones con el respaldo de licencias. Sin esto, la fase 1 no puede arrancar (las sesiones nuevas exigen secreto propio y fuerte).

Secuencia sin desconectar a nadie (misma guía de `.env.example`):

1. Dashboard Vercel → Proyecto `gestion-de-palomares-web-telegram-escritorio` → Settings → Environment Variables.
2. Crear `AUTH_JWT_SECRET` (entornos **Production** y **Preview**) con **el mismo valor actual de `LICENSE_SECRET_SEED`** (revelarlo y copiarlo) → migración sin corte: nadie pierde sesión ni licencia.
3. Redesplegar producción (Deployments → ⋯ → Redeploy) para que el runtime tome la variable.
4. Rotación posterior (opcional, ventana tranquila): `openssl rand -base64 48` → actualizar **solo** `AUTH_JWT_SECRET` → redeploy. Corte acotado: los usuarios web re-inician sesión; **las licencias no se tocan** (siguen con `LICENSE_SECRET_SEED`).

Verificación: con el secreto fuerte configurado, la alerta runtime `[AUTH] El secreto de firma JWT es débil…` (que v4.9.0 imprime en producción si hay placeholder o <32 chars) no debe aparecer en los logs de un cold start.

Equivalente por CLI: `vercel env add AUTH_JWT_SECRET production` (pegar el valor), `vercel env add AUTH_JWT_SECRET preview`, `vercel deploy --prod`.

### B1 — Núcleo de sesiones (modelo + lib + endpoints) · est. 1 día

- `prisma/schema.prisma`: modelo `Session` + migración (`20261129…_sessions`).
- `src/lib/session.ts` (nuevo): `hashToken`, `createSession`, `validateSession` (deslizante + absoluto + revocado), `rotateSession` — emite el token nuevo y marca la fila ANTIGUA con `replacedById` + `retiredAt` — y detección de replay: si el token PRESENTADO resuelve a una fila ya retirada (`replacedById != null`), es un replay → revocar la familia completa. El estado de rotación vive en la fila retirada, nunca en la nueva (la nueva siempre nace limpia; un `rotatedFromId` en la fila nueva produciría falsos positivos al primer uso tras el refresh). `revokeAllForUser`, `revokeFamily`. Todo con `$transaction` + `pg_advisory_xact_lock` por familia en la rotación (mismo patrón atómico de PG-01/PG-14: dos refresh concurrentes no pueden rotar dos veces).
- Endpoints de la tabla §2.2 + rate-limit con el limiter **atómico de BD** (`dbCheckRateLimit` — el mismo de las rutas sensibles de auth como `checkGoogleLoginRateLimit`; el `checkRateLimit` en memoria es best-effort por instancia y NO sirve para auth en serverless).
- `src/lib/auth.ts`: `extractUserId` con los 4 métodos y el cache LRU.
- Tests unitarios: creación/validación/rotación/replay/revocación/TTL deslizante vs absoluto (~15).
- **No cambia ningún consumidor**: el Bearer JWT legacy sigue siendo el método activo; las rutas nuevas quedan detrás de feature flag de respuesta (`sessionMode`).

### B2 — Cookie HttpOnly en web/QvaPay · est. 1 día

- Rutas emisoras (`/api/auth/google`, `/api/auth/google/callback`, `/api/auth/qvapay`, `/api/auth/setup`): además del `token` en el body (compatibilidad), **Set-Cookie `__Host-palomagest-session`** (HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=7d). El cliente que soporte cookie deja de persistir el token en `localStorage`.
- `src/lib/api.ts`: en 401 con sesión tipo cookie → un único intento de `/api/auth/refresh` y reintento de la petición original (sin bucle: flag `retriedAuth`).
- `AuthProvider`: prioridad cookie — `GET /api/auth/session` primero; `localStorage` queda como legacy/migración.
- CSRF: SameSite=Lax + verificación de `Origin` (allowlist `gestiondepalomares.cu`) en las rutas mutantes con cookie. El canal nativo (Bearer) no es afectado por CSRF.
- E2E flows: login Google y QvaPay en modo cookie (el simulador ya monta el webview); aserción de flags de la cookie (no legible por `document.cookie`).

### B3 — Canje initData → sesión (Telegram) · est. 0,5–1 día

- `/api/auth/telegram/exchange`: valida `initData` (ventana vigente) → upsert de usuario (misma lógica de `/api/auth/telegram`) → sesión `platform:'telegram'`.
- `TelegramProvider`/`AuthProvider`: al arrancar el canal telegram, si no hay sesión válida **y la elección de identidad no es `logged-out`** (`telegram-identity`) → **un** canje automático; a partir de ahí la webview viaja con sesión propia. El logout explícito se PRESERVA: la initData sigue presente en el webview tras cerrar sesión, pero nunca se canjea en automático — el usuario vuelve a entrar solo desde la pantalla de elección, como hoy. `X-Telegram-Init-Data` sigue como fallback durante la migración (B6 lo retira).
- La initData deja de viajar en cada request: la ventana de 7 días pasa a importar **solo en el momento del canje**.
- E2E flows: canje OK, initData inválida → 401 con `reason` (los mensajes diferenciados ya existen), sesión expirada → re-canje con initData fresca.

### B4 — App Links verificados + código temporal (web) · est. 1 día

- `public/.well-known/assetlinks.json` (servido por el origen, sin redirects):

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "com.ada.palomagest.com",
    "sha256_cert_fingerprints": [
      "2F:16:CA:7B:56:53:0A:75:AF:6B:2C:5F:01:1F:04:FA:96:C5:D7:14:EB:F4:13:84:AE:E5:A0:04:92:EE:7F:2A"
    ]
  }
}]
```

  (huella pública del keystore v2, ya verificada en cada build por `release-apk.yml` del repo PalomaGest-APK).
- `/api/auth/link-code` + `/api/auth/exchange`: código de un solo uso (60 s) ligado a la sesión web + nonce generado por el shell; el JWT **nunca** vuelve a viajar por URL.
- Sustitución de `tryNativeReturn`: en vez de `palomagest://auth#token=…`, el retorno al shell navega a `https://gestiondepalomares.cu/auth/complete?code=…&nonce=…` (App Link verificado → `appUrlOpen` en MainActivity). El esquema custom se conserva como fallback durante 2 versiones de APK (adopción).
- `AndroidManifest.xml`: nuevo `intent-filter` con `android:autoVerify="true"` para `https://gestiondepalomares.cu/auth` — **requiere release APK** (se coordina con B5).
- E2E smoke: `GET /.well-known/assetlinks.json` → 200, JSON con la huella correcta (regresión de la verificación de App Links).
- **Matriz de prueba manual obligatoria** (no reproducible en CI): APK WebView-login, navegador del sistema, PWA instalada, y verificación con `adb shell pm get-app-links com.ada.palomagest.com`.

### B5 — APK: almacenamiento seguro + migración del token legacy · est. 1 día + release APK

- Almacenamiento del token opaco con cifrado a nivel de dispositivo (Keystore): plugin `@capacitor-community/secure-storage` (o equivalente Keystore-backed) — decisión dentro del bloque validando la matriz de dependencias del lockfile; alternativa documentada: `@capacitor/preferences` sabiendo que NO cifra (el token opaco rotatorio y revocable ya es una mejora estricta vs. el JWT de 30d en localStorage, pero el cifrado nativo es el objetivo).
  **Decisión tomada (v4.13.0)**: `@capacitor-community/secure-storage` NO existe en npm (404); el equivalente Keystore-backed compatible con el Capacitor 8 del proyecto es **`capacitor-secure-storage-plugin@0.14.2`** (peer `@capacitor/core >=8.0.0`, cifrado con clave del AndroidKeyStore no exportable, API get/set/remove/clear). Registrado en package.json; el `cap sync` del pipeline de release-apk.yml lo incorpora al bundle.
- Migración transparente: primer arranque con token legacy en localStorage → canje silencioso por `/api/auth/refresh` (legacy→opaco) → wipe del localStorage y escritura al almacenamiento seguro.
- `appUrlOpen` maneja la URL `https://…/auth/complete?code=…` además del esquema legacy.
- Release APK vNext (manifest + storage): sube `versionName`/`versionCode` + CHANGELOG; el pipeline de PalomaGest-APK publica firmada con digest y `/api/release` la sirve con verificación SHA-256 (PG-15).

### B6 — Teardown y endurecimiento final · est. 0,5 día

- Retiro del flujo `#palomagest-token` (hash) y del esquema `palomagest://` del manifest (tras ≥2 versiones de APK con dual soporte y telemetría de adopción por plataforma desde la tabla `Session`).
- `TELEGRAM_INITDATA_MAX_AGE_S`: 7 días → **24 h** (la initData solo se usa en el canje; el caso del webview vivo queda cubierto por la sesión deslizante de 7 días — el usuario solo re-canjea al reabrir desde el bot, que trae initData fresca). Parámetro conservado para ajuste fino con los logs de `reason:'expired'`.
- `extractUserId`: retiro del Bearer JWT legacy (solo opaco + initData del canje). El contrato estricto de `verifyJWT` (PG-07) se mantiene para validar los JWT durante toda la ventana de migración.
- Smoke diario: aserción de que `/api/auth/refresh` sin sesión → 401 y que la cookie de una sesión nueva no es legible desde JS.

## 4. Cronograma y entregables

| Versión | Bloques | Entregable |
|---|---|---|
| v4.10.0 | B0 (ops) + B1 + B2 | Núcleo de sesiones + cookie en web/QvaPay (dual-mode con Bearer legacy) |
| v4.11.0 | B3 + B4 (parte web: assetlinks + link-code) | Canje initData + App Links servidos; APK aún con Bearer |
| v4.12.0 (APK) | B4 (manifest) + B5 (parte web del flujo) | APK con manifest App Links publicado; assetlinks servido |
| v4.13.0 (APK) | B5 (completo) | APK con storage seguro (Keystore) + migración legacy |
| v4.14.0 | B6 | Teardown: sin JWT en URLs, sin esquema custom, initData 24 h |

**Criterios de salida de la Fase 1 de la auditoría** (los que faltan): sesiones con expiración y revocación controladas por el servidor; initData no reutilizable indefinidamente (canje único + ventana 24 h); deep link verificado (App Links + nonce) sin transporte de credenciales por URL. (Los otros criterios — JWT estricto, rate limits atómicos, step-up — quedaron cubiertos en v4.9.0.)

## 5. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| El webview de QvaPay no persiste cookies entre aperturas | El `/api/auth/telegram/exchange` y el login QvaPay devuelven también `{ token }` para `intent:'native'`/clientes sin cookie: mismo backend, dos transportes. Se prueba en el simulador (F7) antes del merge |
| Adopción fragmentada de la APK (usuarios en versiones viejas) | Dual-mode ≥2 versiones: Bearer JWT legacy + esquema `palomagest://` activos hasta B6; telemetría por `Session.platform` |
| Rotación concurrente (dos pestañas refrescan a la vez) | `pg_advisory_xact_lock` por familia — patrón ya probado en sync-push (PG-01) |
| Cold start de Neon en cada validación | Lookup por PK (hash) + cache LRU 60 s idéntico al actual de `tokenVersion` |
| Flujo Google-redirect cambia de contrato | Se mantiene la respuesta con `token` en el body durante toda la migración; la cookie es aditiva |
| `__Host-` prefix exige HTTPS + Path=/ + sin Domain | Cumplido en producción (gestiondepalomares.cu, Vercel TLS); documentado en el PR |

## 6. Fuera de alcance (explícito)

- Reautenticación de segundo canal para step-up (la app no tiene contraseñas; ya documentado en PG-09/PG-25 como confirmación de presencia).
- Resolución campo a campo de conflictos de sync (PG-04) y CSP con nonce (PG-12) — fases 2-4.
- Actualización de React 19.2.9+/matriz RSC (sección 6 de la auditoría) — ventana de mantenimiento aparte.
