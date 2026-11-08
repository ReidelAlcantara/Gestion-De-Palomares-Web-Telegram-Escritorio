# ESTADO DE DESARROLLO — PalomaGest × QvaPay

> **Documento vivo de transferencia de contexto.** Si la conversación se agota, este archivo +
> `docs/plan-qvapay-miniapps.md` contienen TODO lo necesario para continuar sin perder estado.
> Última actualización: **2026-11-08** · Autores: Reidel Alcantara Castellano (orquestador) +
> GLM 5.3 (desarrollador compañero).

---

## 1. Identidad del proyecto

| Item | Valor |
|---|---|
| Repo | `ReidelAlcantara/Gestion-De-Palomares-Web-Telegram-Escritorio` (main) |
| App | **PalomaGest** v4.2.0 → camino a v5.0 (integración QvaPay) |
| Producción | `https://gestiondepalomares.cu` (Vercel, dominio propio) |
| Base de datos | Neon, proyecto `palomagest` (`damp-bird-76745436`), rama `production` (`br-aged-flower-amyflybp`), endpoint `ep-snowy-morning-amh4b9em…` |
| Stack | Next.js 16 (App Router) + React 19 + Prisma 7 (adapter-pg, Neon) + Tailwind 4 + shadcn/Radix + Zustand + TanStack Query + Dexie (offline) + Capacitor 8 (APK) + Telegram MiniApp SDK + Cloudinary + Sentry + PWA |
| APK | GitHub Releases `ReidelAlcantara/PalomaGest-APK` (auto-update vía `/api/release`) |
| Plan maestro | `docs/plan-qvapay-miniapps.md` (v1.0, aprobado por el orquestador el 2026-11-08) |
| Convención de commits | Conventional commits en español; autor `Reidel Alcantara <reidelalcantarac@gmail.com>` + `Co-authored-by: GLM 5.3 <glm-5.3@z.ai>` |

## 2. Objetivo (resumen del encargo)

1. Insertar PalomaGest en el **marketplace de mini-apps de QvaPay** cumpliendo TODAS sus
   directrices oficiales (identidad firmada, cobros por webhook, SDK `window.QvaPay`,
   simulador, directrices de publicación).
2. **Auth**: mini-app QvaPay → SOLO QvaPay; web y APK → QvaPay (vinculación por código) +
   Google. **Eliminar la versión de escritorio** (request-code/verify-code). Telegram se
   retira progresivamente (v5.0 banner → v5.1 eliminación).
3. **Monetización**: Free 30 días; **Pro 1 qUSD/año** (= 1 USD; equivalencia CUP ~1.150 al
   cambio P2P del 7-nov-2026, revisar semanal) para pagos manuales.

## 3. Fases y estado (ver detalle en plan §7)

| Fase | Contenido | Estado |
|---|---|---|
| **F0** | Panel QvaPay: KYC, crear App (app-id/app-secret), ficha mini-app (slug `palomagest`, orígenes permitidos, scopes `profile`), callback webhook, secretos en Vercel, simulador | ✅ **COMPLETADA** (2026-11-08 sesión 3, ver §4 — toda por API, mini-app en borrador 6/6, Modo prueba ON, SIN enviar a revisión) |
| **F1** | Núcleo servidor: `src/lib/qvapay.ts`, `/api/webhooks/qvapay`, CSP, migración Prisma §6, tests | ✅ **COMPLETADA** (2026-11-08, ver §5) |
| F2 | Contorno de plataforma `qvapay` (frontend: QvaPayProvider, tema, botón atrás, header) | ✅ **COMPLETADA** (2026-11-08 sesión 4, ver §4-ter — pendiente validar en simulador/vista previa móvil) |
| F3 | Auth mini-app: `POST /api/auth/qvapay`, AccountScreen solo QvaPay, vinculación de cuentas | ✅ **COMPLETADA** (2026-11-08 sesión 5, ver §4-quater — ruta viva en producción; pendiente login end-to-end en simulador/vista previa móvil) |
| F4 | Monetización: `/api/license/qvapay-payment`, LicenciaScreen (payInvoice / invoice_url), Modo prueba | ⬜ Pendiente |
| F5 | Vinculación web/APK por código (`qvapay-link/start|status|confirm`, WebLoginScreen) | ⬜ Pendiente |
| F6 | Limpieza v5.0 (escritorio fuera + banner Telegram) y v5.1 (Telegram fuera) | ⬜ Pendiente |
| F7 | Pruebas integrales (unit, e2e, simulador, móvil real, offline, seguridad) | ⬜ Pendiente |
| F8 | Ficha de publicación (icono, portada 16:9, descripción) → **envío a revisión** | ⬜ Pendiente (orquestador NO envía hasta validar todo) |
| F9 | Post-lanzamiento (métricas, soporte Conversación, contabilidad) | ⬜ Pendiente |

**Regla del orquestador vigente**: hacer toda la preparación pero **NO enviar la mini-app a
revisión** hasta nueva orden.

## 4. F0 — COMPLETADA (2026-11-08, sesión 3): todo lo ejecutado

**Desbloqueo del 2FA**: el orquestador facilitó por IM el código de 4 dígitos que QvaPay
envía AL EMAIL ("6618"). ESE código (no el PIN de cuenta) es el `two_factor_code` del login:
`POST https://api.qvapay.com/auth/login` con `{email, password, remember: true,
two_factor_code}` → `200 {accessToken (180 días con remember), me{…}}`. El token quedó en
`work/qvapay-login-response.json` (fuera del repo, chmod 600).

**Pasos ejecutados (100% por API, sin tocar el panel web):**

1. **KYC verificado** vía `me.kyc_status = "approved"` ✓. UUID QvaPay del orquestador:
   `c715a5d7-7f23-4d97-a722-785c1104ca52` (username `GodOfWar`) — candidato a
   `ADMIN_QVAPAY_UUID` (aún sin usar en código).
2. **App creada**: `POST https://api.qvapay.com/app/create` (FormData: name, url, logo PNG
   1024² convertido desde `resources/icon.png` — ¡el archivo era JPEG con extensión .png!,
   desc, callback, success_url, cancel_url). → **App UUID `24f1e44a-1eda-4df4-8440-5d8cb23d62f5`**
   ("PalomaGest"). El `app-secret` (se muestra UNA vez) quedó SOLO en Vercel env y en
   `work/qvapay-app-credentials.json` (chmod 600) — JAMÁS en el repo.
3. **Mini-app configurada**: `PUT https://api.qvapay.com/app/{uuid}/miniapp` (JSON; los
   errores zod revelaron el esquema: "expected string/array, received X"). Campos:
   `slug`, `name`, `tagline`, `icon` (URL), `entry_url`, `allowed_origins` (ARRAY),
   `scopes` (ARRAY), `category`, `status`. → miniapp UUID `b9eff05f-f80f-42e3-b0d5-db7d48abe568`.
   Valores: slug `palomagest` · nombre `PalomaGest` · tagline "Gestión integral de palomares:
   cría, salud, capturas y finanzas" · icono `https://gestiondepalomares.cu/icons/icon-512.png`
   (verificado 200 PNG 100 KB) · entry_url `https://gestiondepalomares.cu/?src=qvapay` ·
   allowed_origins `['https://gestiondepalomares.cu']` · scopes `['profile']` · categoría
   `other` · estado **draft** (borrador).
4. **Callback del webhook** configurado en la App: `https://gestiondepalomares.cu/api/webhooks/qvapay` ✓.
5. **Modo prueba (sandbox) ACTIVADO**: `PATCH /app/{uuid}` con `{"sandbox_mode": true}`
   (campo NO documentado, funciona; verificar en cada sesión). Facturas de prueba (`test: true`)
   sin dinero real. **DESACTIVARLO antes de enviar a revisión (F8)**.
6. **Secretos en Vercel** (env, production+preview, encrypted, proyecto
   `prj_RAVZAZBwLVYGnbillZ0K3GiTUU9D`): `QVAPAY_APP_ID`, `QVAPAY_APP_SECRET`,
   `QVAPAY_APP_UUID` (= UUID de la App; el `app_uuid` del init_data es el de la APP, no el de
   la mini-app — confirmado en /docs/miniapps/identity), `QVAPAY_MINIAPP_SLUG=palomagest`,
   `QVAPAY_WEBHOOK_URL`.
7. **Verificaciones en vivo (8-nov-2026)**: CSP de producción incluye `qvapay.com` en
   `script-src` (sdk-sim.js), `img-src` (avatars) y `frame-ancestors` (iframe simulador/app) ✓ ·
   entry URL `/?src=qvapay` → 200 ✓ · webhook sin firma → 401 fail-closed ✓ ·
   `POST /v2/create_invoice` con credenciales App en sandbox → 200 `{test: true, status: paid,
   transaction_uuid: 5d0e9e7c-5596-48f9-b2f5-d18f891aadbb}` ✓ (credenciales servidor-a-servidor OK).
8. **Checklist del panel 6/6** ✅ (owner-KYC, app activa, config, icon, tagline, callback) —
   el botón "Enviar a revisión" estaría habilitado. **NO se envió** (regla vigente del
   orquestador). Ficha pública futura: `https://www.qvapay.com/apps/palomagest`.

**Prueba end-to-end del webhook**: se fabricó localmente una firma válida (HMAC-SHA256 del
cuerpo crudo con el app-secret + timestamp) para la factura sandbox `f0-sandbox-test-001`
(remote_id sin usuario → NO activa licencia, responde 2xx por diseño). Pre-deploy dio
**401** (el secret entra al runtime con el deploy de este commit). Post-deploy esperado:
**200 {ok:true}** — resultado abajo en §4-bis.

**APIs no documentadas/útiles descubiertas** (para F2+):
- `PUT /app/{uuid}/miniapp` — crear/actualizar ficha mini-app (GET devuelve ficha + checklist +
  conversación `thread` con QvaPay + flag `editable`).
- `POST /app/{uuid}/miniapp/messages` — escribir en la Conversación (documentado en publishing).
- `PATCH /app/{uuid}` — acepta `sandbox_mode` además de lo documentado.
- Login: `POST https://api.qvapay.com/auth/login` (docs en `/docs/auth/login`; ver también
  `/docs/auth/request-pin` para pedir el PIN por email).
- Docs completas: `/docs/app/{create,list,detail,update,delete,logs}` y
  `/docs/miniapps/{quickstart,sdk,identity,payments,testing,publishing,catalog}`.

**Pendiente de F0 para el orquestador (cuando quiera, en persona)**: abrir la app móvil
QvaPay → Mini-apps → vista previa del borrador `palomagest` (criterio de salida 0.6 del plan).
La portada 16:9 (`cover`) es opcional para publicar; preparar una buena para F8.

## 4-bis. F0 — verificación POST-DEPLOY (commit f8216d9, 2026-11-08)

| Verificación | Resultado |
|---|---|
| CI GitHub (typecheck+tests+build+lint) | ✅ success |
| Vercel deploy `dpl_DnjyNWUX2wufxYcpJTxcaDAWDRkr` | ✅ READY (con env QVAPAY_* en runtime) |
| Webhook producción con firma VÁLIDA (fabricada con el app-secret) | ✅ **200 {ok:true}** |
| Webhook producción con firma inválida / sin firma | ✅ 401 (fail-closed intacto) |
| BD producción: licencias `qvapay_charge:*` tras la prueba | ✅ **0** (la prueba no activó nada — remote_id sin usuario, por diseño) |
| BD producción: tabla `qvapay_link_codes` + columna `users.qvaPayUuid` + migración `20261108…` | ✅ presentes/aplicada |
| Usuarios con `qvaPayUuid` vinculado | 0 (esperado; F3 los creará) |

**Conclusión**: la cadena completa **QvaPay → factura sandbox → webhook firmado → validación
HMAC → resolución de usuario → (sin activación para remote_id de prueba)** funciona en
producción. El webhook queda ARMADO para activaciones reales cuando F3/F4 existan.

## 4-ter. F2 — contorno de plataforma `qvapay` (frontend), implementado

| Archivo | Cambio |
|---|---|
| `src/lib/platform.ts` | Plataforma `'qvapay'` nueva (orden: Capacitor → **QvaPay** → Telegram → web/browser). `isQvaPayMiniApp()` (presencia de `window.QvaPay`), `isQvaPay()`. `drawerNavigationEnabled()` incluye qvapay (drawer + bottom nav acoplada como APK/Telegram); `floatingBottomBarEnabled()` la excluye |
| `src/lib/qvapay-client.ts` (nuevo) | Tipos del puente SDK v1 (`QvaPayBridge`, tema, header actions, errores por `code`) + `declare global Window.QvaPay`; `isQvaPayBridge()`, `waitForQvaPayBridge()` (evento `qvapay:ready` del simulador con timeout), `toQvaPayHapticStyle()` (mapeo tick→light), `screenSubtitle()` (mapa de subtítulos ≤48 chars para las 27 pantallas) y `hasRealBackTarget()` (regla atrás espejo de AndroidBackHandler: splash nunca destino) |
| `src/components/providers/QvaPayProvider.tsx` (nuevo) | Contorno completo: espera del puente, `Q.ready()`, tema (`getTheme` → next-themes + `themeChanged` en caliente), color de marca `#01084E` (3.7.1+), clase `in-qvapay` + `header.set({subtitle, actions:[search, bell]})` + `headerAction` → eventos `palomagest:open-search/open-notifications`, botón atrás dinámico (`backButton.set({visible})` según historial/drawer + `backButton` → goBack | doble pulsación → `Q.close()`), aviso único de idioma no-español, `palomagest:auth-logout` → `Q.close()`. Fuera de la mini-app es un no-op total |
| `src/app/page.tsx` | `QvaPayProvider` montado DENTRO del ThemeProvider (necesita `setTheme`) envolviendo AppShell |
| `src/app/layout.tsx` | `sdk-sim.js` con `beforeInteractive` (7.7 KB, oficialmente inofensivo en producción — misma técnica que telegram-web-app.js; garantiza `window.QvaPay` antes de hidratar en el simulador) + inline script anti-flash (añade `in-qvapay` si el puente ya existe, antes del primer render) |
| `src/app/globals.css` | Reglas `html.in-qvapay`: oculta `.header-surface` (sin doble barra, directriz), safe-areas top/bottom (webview edge-to-edge en zona de gestos), `.bottomnav-surface` y `.bottomsheet-safe` con padding extra |
| `src/lib/haptics.ts` | `triggerHaptic` intenta PRIMERO `Q.ui.haptic` del puente (fire-and-forget) y cae a Capacitor/web si no — todos los éxitos de guardado existentes ya vibran en la mini-app sin tocar call-sites |
| `src/lib/api.ts` | `apiFetch` usa Bearer también en `qvapay` (mismo JWT que web) + limpieza de sesión en 401 |
| `src/components/providers/AuthProvider.tsx` | Restauración de sesión JWT en `qvapay` igual que web (localStorage del webview persiste; el token lo emitirá F3); `logout()` emite `palomagest:auth-logout` |
| `src/components/screens/SplashScreen.tsx` | Dentro de la mini-app se salta el landing (usuario ya viene del catálogo) → directo a register/dashboard |
| `src/components/layout/CommandPalette.tsx` + `Header.tsx` | Escuchan `palomagest:open-search` / `palomagest:open-notifications` (acciones del header nativo; el NotificationDrawer viaja por portal, el Header sigue montado aunque su superficie esté oculta) |
| `src/lib/__tests__/qvapay-client.test.ts` (nuevo) | 20 tests: prioridades de detectPlatform (Capacitor>QvaPay>Telegram, sesión web no dispara), drawer sí/barra flotante no, `hasRealBackTarget` (splash transitoria), subtítulos ≤48 chars en las 27 pantallas, mapeo de hápticos (tick→light), `waitForQvaPayBridge` (inmediato/evento/timeout) |

**Verificación ejecutada**: `tsc --noEmit` ✅ · `vitest run` **234/234** ✅ (20 nuevos) · `eslint` ✅ ·
`next build` completo ✅ (compile + TypeScript + 53 páginas, con `prisma generate` previo).

**Despliegue (commit `4fbc193`, 2026-11-08)**: CI GitHub **verde** · Vercel deployment
`dpl_E4PCW586F14ezmeyTkLbrEEp5dWi` **READY** · verificado EN VIVO: el HTML de producción
incluye `sdk-sim.js` (beforeInteractive) y el script anti-flash `in-qvapay` · CSP con
`https://www.qvapay.com` en `script-src` · `sdk-sim.js` accesible (200 · 7722 B) · webhook
sigue fail-closed (401 sin firma).

**Notas para F3+**:
1. `sdk-sim.js` se carga para TODAS las plataformas (7.7 KB cacheado, recomendación oficial);
   si algún día molesta en Lighthouse, condicionarlo a iframe+referrer qvapay.com con un
   document.write síncrono.
2. El botón izquierdo de QvaPay es X (cerrar) en la raíz y flecha cuando `hasRealBackTarget`
   o el drawer está abierto — la lógica vive en el effect de navegación del provider.
3. `useQvaPay()` expone `{ isQvaPay, language }` para F3 (AccountScreen) y F4 (payInvoice).
4. La sesión de la mini-app NO es automática: F3 implementará `POST /api/auth/qvapay` con
   `requestLogin({scopes:['profile']})` + `verifyQvaPayInitData` (ya listo en servidor desde F1).

**Pendiente de validar en persona (orquestador)**: abrir el panel QvaPay → App PalomaGest →
pestaña Simulador → URL `https://gestiondepalomares.cu/?src=qvapay` (o producción): debe
 cargar sin blank, sin doble barra, con subtítulo por pantalla y atrás funcional. También la
 vista previa en la app móvil (Mini-apps → borrador palomagest).

## 4-quater. F3 — autenticación QvaPay de la mini-app, implementada (commit `ddf15a3`)

| Archivo | Cambio |
|---|---|
| `src/lib/qvapay.ts` | `verifyQvaPayInitData` acepta `registerNonce:false` — el SONDEO no quema el nonce (el mismo init_data sirve para la llamada definitiva `create:true`; el chequeo anti-replay se mantiene: un nonce YA quemado tampoco vale para sondear) |
| `src/lib/qvapay-auth-server.ts` (nuevo) | `resolveQvaPayAccount(identity, {create})`: (a) `qvaPayUuid` vinculado → login directo + refresco de `qvaPayUsername` si el @handle cambió (tolerante a fallos); (b) sin cuenta y sin create → null (`unlinked`, nada se materializa); (c) con create → creación `telegramId:null` (plan §6), username = name+lastname del profile (fallback @handle), `tipsCompleted:false` (como Telegram: verá los tips), race-safety: unique violation → re-lectura devuelve la cuenta ganadora. SIN merge automático por semejanza (anti-secuestro) |
| `src/app/api/auth/qvapay/route.ts` (nuevo) | POST `{initData, create?}`: dormante 503 sin secretos · 400 sin initData / create no-boolean · 401 firma/app_uuid/auth_date/nonce · 429 rate limit · sondeo `unlinked` (devuelve @handle, sin token) · sesión `{token, user, isNewAccount}` con JWT 30 d revocable (`{userId, tv}` — mismo `createJWT` que Google). El nonce se quema SOLO en create:true |
| `src/lib/rate-limit.ts` | `checkQvaPayLoginRateLimit(ip)`: 10/15 min (mismo presupuesto que Google; el flujo normal son 1-2 llamadas) |
| `src/components/screens/auth/QvaPayLoginCard.tsx` (nuevo) | Tarjeta reutilizable: UN botón "Continuar con QvaPay" (gesto del usuario → `Q.auth.requestLogin({scopes:['profile']})` → sondeo → sesión/onboarding con háptico y toast de bienvenida). Estado `unlinked` → panel "Nueva en PalomaGest": [Crear mi cuenta] (create:true) + ruta honesta para usuarios Google/Telegram ("vincula desde la web — próximamente / soporte"; sin merge por semejanza) + Volver. Errores por `code` vía `qvapayLoginErrorMessage` (USER_CANCELLED silencioso) |
| `src/components/screens/auth/AccountScreen.tsx` | Rama `isQvaPay` (prioritaria): SOLO la tarjeta QvaPay — sin Google, sin Telegram, sin enlace a login web (directriz oficial). En web/telegram el comportamiento previo queda intacto |
| `src/components/screens/auth/WebLoginScreen.tsx` | Rama `isQvaPay`: si alguien aterriza en login dentro del contenedor, SOLO la tarjeta QvaPay (ningún otro método de login en la mini-app). El formulario Telegram+código queda para web pura |
| `src/components/providers/AuthProvider.tsx` | `AuthUser` exportado y `telegramId: string \| null` (cuentas nacidas en QvaPay). La restauración de sesión ya funcionaba desde F2 |
| `src/lib/qvapay-client.ts` | `qvapayLoginErrorMessage(err)`: mapa de codes del puente → español (USER_CANCELLED→null silencio, NOT_ALLOWED/NETWORK/BUSY accionables, resto genérico de reintento) |
| Tests (`qvapay.test.ts`, `qvapay-auth.test.ts` nuevo, `qvapay-client.test.ts`) | 18 nuevos (252 total): registerNonce (sondeo repetible, nonce quemado rechazado también en sondeo), ruta completa con BD en memoria (dormante 503, 400s, 401 firma/app_uuid/caducado, login directo + JWT 30 d + tv, refresco de @handle, unlinked sin crear Y sin quemar nonce, creación con telegramId null + username del profile, carrera create→re-lectura, 11º intento → 429), mensajes de error |

**Verificación ejecutada**: `tsc --noEmit` ✅ · `vitest run` **252/252** ✅ (18 nuevos) · `eslint` ✅ ·
`next build` completo ✅ (con `prisma generate` previo y envs dummy como CI).

**Despliegue (commit `ddf15a3`, 2026-11-08)**: CI GitHub **verde** · Vercel deployment
`dpl_DKVqbdshgRG76CCoRyU7siia4T2H` **READY** · verificado EN VIVO:
`POST /api/auth/qvapay` sin body → **400** `{"error":"initData de QvaPay requerido"}` (los
secretos QVAPAY_* están activos: el modo dormante 503 NO se dispara) · con initData de firma
inválida → **401** `{"error":"Datos de autenticación de QvaPay inválidos o expirados"}`
(fail-closed en producción).

**Decisiones técnicas de F3 (memoria)**:
1. **Sondeo en dos pasos** (`{initData}` → `unlinked` → `{initData, create:true}`): permite
   preguntar "¿crear cuenta nueva?" ANTES de materializar nada. Requirió `registerNonce:false`
   en el sondeo (si no, el nonce moría en la primera llamada y el init_data quedaba inútil).
2. **Sin merge por semejanza**: la identidad QvaPay no comparte identificador verificable con
   cuentas Google/Telegram — la vinculación explícita llega en F5 (código desde la web con
   sesión iniciada). El panel de "cuenta nueva" lo explica al usuario para que no duplique.
3. **JWT sin email**: payload `{userId, tv}` (QvaPay no da email con scope profile);
   `extractUserId` solo necesita `userId` + `tv`.
4. **`tipsCompleted:false`** en cuentas QvaPay nuevas (criterio Telegram: los tips se ven una
   vez; Google usa true porque su flujo no pasa por el splash de tips).

**Pendiente de validar en persona (orquestador)**: en el simulador (panel → Simulador) o vista
previa móvil (Mini-apps → palomagest borrador): botón "Continuar con QvaPay" → diálogo nativo
de identidad → sesión iniciada → onboarding (Configurar Palomar) → JWT persiste al reabrir
(30 días) → "Cerrar sesión" cierra la mini-app. Con la cuenta del dueño: primera vez → panel
"Nueva en PalomaGest".

## 5. F1 — lo implementado (commit de este documento)

| Archivo | Cambio |
|---|---|
| `prisma/schema.prisma` | `User.telegramId` → nullable; nuevos `User.qvaPayUuid` (unique) + `User.qvaPayUsername`; `LicenseType.QVAPAY`; modelo `QvaPayLinkCode` (tabla `qvapay_link_codes`: code único, userId auditoría, expiresAt índice, consumedAt canje atómico) |
| `prisma/migrations/20261108000000_qvapay_auth/` | SQL de lo anterior (validado en rama efímera de Neon copiada de producción: aplica limpio; rama eliminada tras la prueba) |
| `src/lib/qvapay.ts` (nuevo) | Núcleo server-only: `verifyQvaPayInitData` (algoritmo oficial exacto: sort alfabético + `\n` + `secret_key=HMAC_SHA256("QvaPayMiniApp", app-secret)` + timing-safe + app_uuid + frescura 24 h + nonce anti-replay), `createQvaPayInvoice` (POST `/v2/create_invoice` con headers `app-id`/`app-secret`, responde `transaction_uuid`), `isValidQvaPayWebhook` (HMAC-SHA256 del cuerpo CRUDO + ventana timestamp 5 min, fail-closed), `generateQvaPayLinkCode` (A-Z2-9 sin ambiguos, PRNG), constantes `PRO_LICENSE_PRICE_QUSD=1.0` y `PRO_LICENSE_DAYS=365`. Secretos leídos POR LLAMADA (testable, sin estado) |
| `src/app/api/webhooks/qvapay/route.ts` (nuevo) | Webhook de pagos: firma sobre cuerpo crudo (`request.text()`, nunca re-serializado), 401 fail-closed sin `QVAPAY_APP_SECRET`, ignora status ≠ `paid`, valida importe == 1.00 qUSD, resuelve `remote_id`→userId, **idempotencia global** por `notes='qvapay_charge:<transaction_uuid>'`, activa licencia `QVAPAY` 365 días con **herencia de extensión** (si no vence: +365 desde `expiresAt`), marca `LicenseRequest` PENDING→APPROVED, responde 2xx rápido |
| `next.config.ts` | CSP: `script-src` += `https://www.qvapay.com` (sdk-sim.js del simulador); `img-src` += `https://*.qvapay.com` (avatars); `frame-ancestors` += `https://www.qvapay.com` (iframe del simulador) |
| `src/lib/google-auth-server.ts` | `ResolvedAccount.telegramId: string | null` (consecuencia del nullable) |
| `src/app/api/notifications/process-pending/route.ts` | `hasTelegramChannel()`: cuentas QvaPay (`telegramId` null) reciben entrega in-app (SENT directo), igual que las sintéticas `email-`/`google-` |
| `src/lib/__tests__/qvapay.test.ts` (nuevo) | 22 tests: round-trip de firma, hash manipulado, app_uuid ajeno, secret ajeno, auth_date caducado, replay de nonce, user sin uuid/JSON corrupto, fail-closed sin secret, hash no-hex64, webhook válido/inválido/alterado/otro secret/timestamp fuera de ventana/ausente/malformado, códigos de vinculación (longitud, alfabeto, entropía), precio 1 qUSD |
| `src/app/api/webhooks/qvapay/route.test.ts` (nuevo) | 10 tests de la ruta: 401 sin firma válida sin tocar BD, fail-closed sin secret, activación completa (licencia QVAPAY +365 d + notas + APPROVED), herencia de extensión (+465 d si faltaban 100 d), reintento idempotente sin re-activar, FAILED ignorado, importe 9.99 no activa, usuario inexistente asume, paid sin uuid no activa |

**Verificación ejecutada**: `tsc --noEmit` ✅ · `vitest run` **214/214** ✅ (32 nuevos) ·
`eslint` ✅ · `next build` compile webpack ✅ (el type-check in-build se omitió por RAM del
sandbox; CI de GitHub lo ejecuta) · `prisma migrate deploy` contra copia de producción ✅.

**Despliegue a producción (2026-11-08, commit `a3090c0`)**: CI de GitHub verde
(typecheck+tests+build+lint) · Vercel deployment `dpl_9Ao58Y4SVfxMGT3c7y2GqbkVZZQt` READY
· migración `20261108000000_qvapay_auth` aplicada a producción (logs del build: "All
migrations have been successfully applied") · `https://gestiondepalomares.cu` responde 200
con la CSP nueva (qvapay.com en frame-ancestors/script-src/img-src) ·
`/api/webhooks/qvapay` en producción responde **401** sin firma y con firma falsa
(fail-closed verificado en vivo).

## 6. Decisiones técnicas tomadas en F1 (memoria para F2+)

1. **Idempotencia global** del webhook por `transaction_uuid` (no por usuario): el uuid de
   transacción es único en QvaPay; evita doble activación aunque el cargo llegue referenciado
   desde otra cuenta. Patrón `notes='qvapay_charge:<uuid>'` (espejo del Stars).
2. **Herencia de extensión** al renovar: base = `max(license.expiresAt, ahora)` + 365 días
   (plan §7-F4; el webhook de Telegram no lo hacía — ahí se mantiene igual para no tocar lo
   probado).
3. **`QvaPayLinkCode.userId`** añadido al modelo del plan (el plan no lo tenía): necesario
   para que `/api/auth/qvapay-link/status` sepa de QUIÉN emitir el JWT tras el canje. Sin FK
   a `users` (código efímero de 10 min; userId es auditoría).
4. **`create_invoice` solo devuelve `transaction_uuid`** (verificado en la doc oficial): el
   flujo web de F4 necesita `invoice_url` → investigar `GET /v2/transactions/:uuid` u otra vía
   cuando llegue F4 (nota en plan §5.2-B).
5. **Amount llega como string** (`"1.00"`) en el webhook: se parsea con `Number()` y compara
   con tolerancia 0.001.
6. **Timestamp del webhook es obligatorio** en nuestra validación (fail-closed anti-replay)
   aunque la doc no explicita si SIEMPRE viene — si QvaPay omitiera la cabecera en algún
   reintento, el webhook se rechazaría: vigilar en el Modo prueba (F4) y relajar solo si se
   confirma.
7. **Nonce anti-replay en memoria por instancia** (Map con poda perezosa): suficiente junto al
   `auth_date` ≤ 24 h; documentado en el código.
8. **Notificaciones**: `telegramId === null` (cuentas QvaPay) → entrega in-app (SENT directo),
   mismo tratamiento que sintéticas `email-`/`google-`.

## 7. Credenciales y seguridad (estado)

- El orquestador facilitó por IM tokens de **GitHub, Vercel y Neon** y credenciales de
  **QvaPay** (email/contraseña/PIN de cuenta + código 2FA). **Ninguno está ni estará en el
  repo ni en la documentación** — se usan solo por variables de entorno del proceso.
- El orquestador **revocará** los tokens al finalizar (regla acordada).
- `QVAPAY_APP_SECRET` YA vive en Vercel env (production+preview) desde F0; el `.env.example`
  documenta todas las variables. Copia local temporal: `work/qvapay-app-credentials.json`.
- Token Bearer QvaPay (180 días) en `work/qvapay-login-response.json` — útil mientras dure la
  sesión de preparación; el orquestador puede invalidarlo cambiando contraseña/PIN.
- PIN de cuenta QvaPay ≠ código 2FA del login (lección de F0, §4).

## 8. Cómo continuar (checklist para un chat nuevo)

1. Clonar el repo y leer: `docs/ESTADO-DESARROLLO.md` (este archivo) + `docs/plan-qvapay-miniapps.md`.
2. Estado de fases: §3 de este documento. Próximo hito lógico: **F4** (monetización 1 qUSD/año,
   ver §10) — F0-F3 completadas. Pendiente en persona: validar F2/F3 en simulador y móvil.
3. Convenciones: commits en español con co-autoría; tests con vitest (mock de BD con
   `vi.hoisted`); el acceso a QvaPay SIEMPRE por `src/lib/qvapay.ts`.
4. Producción: push a `main` despliega en Vercel y aplica `prisma migrate deploy`
   (`vercel-build`). CI: typecheck+tests+build+lint en cada push.
5. Regla vigente: **NO enviar la mini-app a revisión** hasta orden expresa del orquestador.

## 9. Registro de sesiones

| Fecha | Sesión | Resultado |
|---|---|---|
| 2026-11-08 | 1 | Mapeo completo del repo + verificación de infra con tokens + investigación directrices QvaPay + plan maestro v1.0 + README + `.env.example` (commit `61ceaaa`) |
| 2026-11-08 | 2 | F0 intentada (bloqueada en 2FA, §4) · **F1 completada y DESPLEGADA a producción** (núcleo, webhook, CSP, migración aplicada, 32 tests, CI verde, verificación en vivo del 401 fail-closed) + este documento de estado |
| 2026-11-08 | 3 | **F0 COMPLETADA por API** (login 2FA resuelto con código email 6618 · KYC ✓ · App creada `24f1e44a` · mini-app `palomagest` en draft con checklist 6/6 · Modo prueba ON · secretos en Vercel · create_invoice sandbox OK · CSP/webhook verificados en vivo) · docs actualizadas · **NO enviada a revisión** |
| 2026-11-08 | 4 | **F2 COMPLETADA**: plataforma `qvapay` + QvaPayProvider (tema/header/atrás/colores/hápticos/idioma/logout) + sdk-sim beforeInteractive + CSS `in-qvapay` + sesión JWT restaurable + 20 tests (234 total) · build ✅ · deploy verificado |
| 2026-11-08 | 5 | **F3 COMPLETADA**: `POST /api/auth/qvapay` (sondeo unlinked → create, registerNonce:false en sondeo) · `resolveQvaPayAccount` (login/refresco/creación telegramId:null/race-safe) · `QvaPayLoginCard` (un botón, panel cuenta nueva) · AccountScreen/WebLoginScreen solo QvaPay en la mini-app · rate limit · 18 tests (252 total) · CI verde · deploy `dpl_DKVqbdsh` READY · ruta verificada en vivo (400/401) |

## 10. Próximo hito

**F4 — Monetización QvaPay (Pro 1 qUSD/año)**: `POST /api/license/qvapay-payment`
(autenticado + rate limit → `createQvaPayInvoice` amount 1.00, remote_id=userId, 24 h) →
`{transaction_uuid}`; LicenciaScreen mini-app → `Q.payments.payInvoice(uuid)` → háptico+toast
y polling de `/api/license/status` (el webhook —ya en producción desde F1— es el que activa);
web/APK → `invoice_url` (investigar cómo obtenerla: `create_invoice` solo devuelve
`transaction_uuid`, ver §6.4) · estados visuales del trial · retiro de Stars para usuarios
nuevos (v5.0). Ver plan §7-F4.

Pendientes en persona del orquestador (no bloquean F4): validar F2 (simulador: sin doble
barra, atrás, tema) y F3 (login end-to-end real) — checklist §4-ter y §4-quater.
