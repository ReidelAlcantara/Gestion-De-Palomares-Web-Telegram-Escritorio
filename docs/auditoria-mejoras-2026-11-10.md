# Auditoría de mejoras 2026-11-10 — PalomaGest (4 plataformas)

> **Encargo del orquestador**: detectar áreas de mejora en UI, estabilidad y seguridad
> para las cuatro plataformas — **mini-app Telegram, web/PWA, APK Android y mini-app QvaPay** —
> ejecutada el 2026-11-10 (sesión 13) por GLM 5.3 con verificación manual de los hallazgos
> críticos. Estado del código: commit `25c2628` (F8 enviada a revisión en QvaPay).
>
> **Método**: (1) 3 revisiones profundas de código en paralelo (QvaPay / Telegram+Web /
> APK+infra) leyendo completos los archivos clave; (2) `npm audit` sobre el lockfile;
> (3) revisión visual de las pantallas públicas de producción con navegador real
> (móvil 390 px y escritorio 1280 px) + análisis de visión; (4) verificación manual
> de cada hallazgo crítico/alto antes de reportarlo. No se repiten los hallazgos ya
> verificados como OK por `docs/F7-auditoria-seguridad.md` y `docs/auditoria-v4.2.0.md`
> (firmas timing-safe, rate limits, idempotencia, whitelists de sync, CSP, fail-closed,
> y los pendientes documentados M-4/M-5/B-9/B-13/B-14/B-17/B-19).

---

## 1. Resumen ejecutivo

| Plataforma / eje | Críticos | Altos | Medios | Bajos | Veredicto |
|---|---|---|---|---|---|
| Mini-app QvaPay | 0 | 2 | 4 | 7 | Sólida; robustez de sesión y feedback de pago a pulir |
| Mini-app Telegram | 0 | 1 | 4 | 2 | Integración SDK mínima; el mayor margen de mejora UI nativa |
| Web / PWA | 0 | 2 | 5 | 4 | Buena base; rendimiento y resiliencia a mejorar |
| APK Android | 1 | 3 | 3 | 5 | **Keystore en historial git = urgente** |
| Infra / transversal | 2 | 2 | 6 | 6 | **Deps críticas + paywall solo cliente = urgentes** |
| **Total** | **3** | **10** | **22** | **24** | |

**Top 8 acciones inmediatas** (detalle en §9):

1. **Purgar historial git de la keystore de release** y rotarla (A-1).
2. **`npm audit fix`**: `next` 16.1.1 y `@sentry/nextjs` 10.73 están en rangos con
   vulnerabilidades **críticas** publicadas (I-1) — parche disponible sin breaking.
3. **Guard de licencia en servidor** (I-2): hoy el paywall vive solo en el cliente.
4. **Hardening del ApkUpdaterPlugin** (https + allowlist de hosts + checksum SHA-256) (A-2).
5. **Timeout con `AbortSignal` en `apiFetch`** y en las llamadas a api.qvapay.com (I-3).
6. **No cerrar la mini-app QvaPay ante 401 de expiración** — mostrar re-login con 1 tap (Q-1).
7. **Validar `?screen=` contra lista blanca** — crash reproducible por URL hoy (W-1).
8. **Error boundary por pantalla** — hoy cualquier error de render tumba la app entera (W-2).

---

## 2. Hallazgos críticos (P0)

### C-1. [CRÍTICA] [SEGURIDAD] [APK] Keystore de release + contraseñas extraíbles del historial de git

`android/palomagest-release.jks` (2.736 B) y `android/palomagest.properties`
(storePassword/keyPassword, 14 líneas) se commitearon en `3ea04cc` y se borraron del
tree en `17a555a`, pero **siguen extraíbles hoy** (verificado: `git cat-file -e
3ea04cc:android/palomagest-release.jks` → existe). El propio `docs/release-v4.2.0-apk.md`
documenta el método de restauración. Quien obtenga lectura del repo puede firmar un APK
malicioso que Android instalará como **actualización legítima** a través del auto-updater
(combinado con A-2, la verificación de firma de Android deja de ser defensa).

**Propuesta**: (1) purgar el historial con `git filter-repo` (o BFG) y forzar push +
re-clone de todos los clones; (2) **rotar la keystore** asumiendo un único costo de
reinstalación manual para los usuarios actuales (la APK se distribuye por sideload, no
hay Play Store que retenga la firma), o como mínimo tratar la clave como comprometida
y restringir acceso al repo; (3) guardar la nueva keystore cifrada fuera de git
(1Password/age + copia offline). *Nota*: la rotación requiere publicar la siguiente APK
como "instalación nueva" y avisar a los ~usuarios actuales.

### C-2. [CRÍTICA] [SEGURIDAD/NEGOCIO] [TRANSVERSAL] 2 vulnerabilidades críticas en dependencias de producción

`npm audit --omit=dev` → **16 vulnerabilidades (2 críticas, 8 altas, 6 moderadas)** en
dependencias de producción del lockfile:

| Paquete | Instalado | Rango vulnerable | Severidad |
|---|---|---|---|
| `next` | 16.1.1 | 16.0.0 – 16.4.0 | **crítica** |
| `@sentry/nextjs` | 10.73.x | 10.0.0-alpha.0 – 10.76.1 | **crítica** |
| `zod` | 4.0.2 | < 4.6.6 | alta (además: declarado pero **sin uso** en `src/`, ver I-12) |
| `source-map-js`, `deepmerge`, `brace-expansion` (transitivos) | — | — | alta |

`npm audit fix` las resuelve sin cambios de API en el rango semver actual.

**Propuesta**: ejecutar `npm audit fix`, verificar CI verde, deployar y regenerar el APK;
añadir `npm audit --omit=dev --audit-level=high` como paso del CI que falle el build
(aveces con `--exclude` explícito para falsos positivos justificados).

### C-3. [CRÍTICA] [NEGOCIO/SEGURIDAD] [TRANSVERSAL] El paywall (trial/licencia Pro) se exige solo en el cliente

El gate trial→Pro vive exclusivamente en el frontend: `app-store.ts:228-237` persiste
`isPremium/trialInfo` en localStorage y `AppShell.tsx:221-224` redirige la navegación a
la pantalla de licencia; **ninguna** API de datos valida licencia (verificado: `rg
"requirePremium|checkPremium|licenseGuard" src/` → 0 resultados; `proxy.ts` solo aplica
rate limit global). Un usuario con trial vencido puede (a) editar `palomagest-storage`
en DevTools (`isPremium: true`) o (b) llamar a las APIs directamente con su JWT válido
y usar todo el producto gratis para siempre. El webhook y la activación están bien
hechos — el problema es que la puerta no está en el servidor.

**Propuesta**: helper server-side `requireActiveLicense(userId)` que consulte
`License`/trial con caché en memoria de 5 min (mismo patrón que el throttle de
`/status`), aplicado a las rutas de **escritura** de datos y a `/api/sync/push`
(prioridad: que nadie pueda seguir *creando* datos con trial vencido; las lecturas
pueden quedar libres para no romper la exportación/migración). Mantener el gate de UI
como experiencia, no como control. Decidir política del período de gracia offline
(el sync offline legítimo tras vencer debe fallar con un error claro y accionable).

---

## 3. Mini-app QvaPay

> Contexto: en revisión por QvaPay desde el 2026-11-09. Los fixes deben esperar al
> veredicto para no alterar lo que el equipo está probando (regla vigente), salvo
> críticos de seguridad.

### Q-1. [ALTA] [ESTABILIDAD] Cualquier 401 cierra la mini-app sin aviso

Cadena: `apiFetch` (`src/lib/api.ts:121-126`) → evento `palomagest-unauthorized` →
`logout()` (`AuthProvider.tsx:388-393`) → `palomagest:auth-logout` → `Q.close()`
(`QvaPayProvider.tsx:186-189`). Consecuencias: (a) la expiración natural del JWT a los
30 días expulsa al catálogo al usuario que vuelve tras un mes, en vez de mostrar la
tarjeta de re-login (que costaría 1 tap con `requestLogin`); (b) el propio login puede
disparar el cierre: `/api/auth/qvapay` responde 401 con `init_data` caducado (>24 h) y
ese 401 dispara el `close()` global mientras `QvaPayLoginCard` intenta mostrar el error
(`QvaPayLoginCard.tsx:137`).
**Propuesta**: emitir el evento con `{ reason: 'expired' | 'revoked' }`; eximir las
rutas `/api/auth/*` del manejo global del 401; en la plataforma qvapay, ante expiración
mostrar de nuevo `QvaPayLoginCard` (re-login silencioso casi siempre) en vez de cerrar.

### Q-2. [ALTA] [ESTABILIDAD] Ningún fetch tiene timeout/AbortController

Verificado: 0 usos de `AbortSignal` en `src/`. En el cliente, `apiFetch`
(`api.ts:111-114`) puede colgarse indefinidamente en redes móviles inestables dejando
botones en "Verificando…/Creando cuenta…" para siempre (el usuario debe cerrar la
mini-app). En el servidor, `createQvaPayInvoice` (`qvapay.ts:275`) y
`fetchQvaPayTransactionStatus` (`qvapay.ts:405`) cuelgan hasta el `maxDuration` de la
función serverless → 502 genérico. *(Se comparte con W/I — solución única en I-3.)*
**Propuesta**: `AbortSignal.timeout(10_000)` en las llamadas a api.qvapay.com;
timeout por defecto de 20 s en `apiFetch` sobreescribible por llamada.

### Q-3. [MEDIA] [ESTABILIDAD] Polling de confirmación de pago sin tope y con 429 silencioso

`setInterval(tick, 4000)` (`LicenciaScreen.tsx:133`) corre mientras la pantalla esté
montada (la factura vive 24 h → horas de polling); al superar el rate limit de
90/5 min, el 429 se ignora (`res.ok` falso → nada, líneas 108-122) y el usuario queda
en "Confirmando tu pago…" sin feedback alguno.
**Propuesta**: tope de duración (caducidad de la factura o ~10 min), backoff
exponencial, y aviso visible si llega 429 ("esperando un momento…").

### Q-4. [MEDIA] [UI] En el canal Telegram el pago QvaPay abre con `window.open`

`LicenciaScreen.tsx:191` (y `:234`): dentro del WebView de Telegram los popups suelen
bloquearse; lo idiomático es `Telegram.WebApp.openLink()` (el objeto ya está disponible
en la misma pantalla para Stars, línea 220). En web/APK `window.open` es correcto.
**Propuesta**: rama `platform === 'telegram'` → `openLink`.

### Q-5. [MEDIA] [CALIDAD/SEGURIDAD] Alfabeto de códigos de vinculación duplicado y divergente

`qvapay.ts:61` usa 31 chars (**sin L**) y `qvapay-link-server.ts:29` usa 32 chars
(**con L**); ambos comentan "31^6 ≈ 887M". Además `generateQvaPayLinkCode`
(`qvapay.ts:479-485`) y `LINK_CODE_LENGTH/TTL_MINUTES` son código muerto (solo tests).
**Propuesta**: única fuente de verdad en `qvapay-link-server.ts`, eliminar el duplicado,
corregir comentarios de entropía.

### Q-6. [MEDIA] [UI/ACCESIBILIDAD] Tipografías de 7–10 px y contraste bajo en pantallas QvaPay

`text-[9px]/[10px]` con `text-muted-foreground/70` (`QvaPayLoginCard.tsx:170-182`),
`text-[7px]` (`WebLoginScreen.tsx:484`), `opacity-40/50` sobre muted
(`AccountScreen.tsx:142`, `LicenciaScreen.tsx:350`). Muy probablemente incumple WCAG AA
y la revisión de calidad de QvaPay lo penaliza.
**Propuesta**: mínimo 12 px para texto de lectura; evitar opacidades <60 % sobre
`muted-foreground`. *(Transversal — ver §8 visual.)*

### Q-7. [BAJA] [ESTABILIDAD] El polling de confirmación arranca tarde

`startQpPolling` se llama solo **después** de que `payInvoice` resuelva
(`LicenciaScreen.tsx:170-177`): si la hoja de pago queda atascada, la activación por
webhook no se refleja en pantalla.
**Propuesta**: iniciar el polling inmediatamente tras crear la factura, en paralelo
con `payInvoice`.

### Q-8. [BAJA] [UI] Inputs sin etiqueta accesible y errores no anunciados

Campo de código de `QvaPayWebLinkCard` (90-105) y clave regalo (`LicenciaScreen.tsx:583-588`)
solo con `placeholder`; cajas de error sin `role="alert"`/`aria-live`.
**Propuesta**: `aria-label` explícito + `role="alert"` en regiones de error.

### Q-9. [BAJA] [UI] Copy desactualizado

`QvaPayLoginCard.tsx:207-209`: "vincula QvaPay desde Configuración **(próximamente)**" —
F5 ya está en producción (`QvaPayWebLinkCard` montado en `ConfiguracionScreen.tsx:640`).
**Propuesta**: actualizar al texto real.

### Q-10. [BAJA] [UI] Placeholder y filtro incoherentes con el alfabeto

Placeholder "ABC123" (`QvaPayWebLinkCard.tsx:95`) contiene `1`, que no existe en el
alfabeto; el filtro deja teclear I/O/0/1 y el servidor responde "Código inválido: son
6 letras y números" cuando el usuario sí escribió 6 alfanuméricos.
**Propuesta**: placeholder tipo "AB3D7K" + mensaje específico "el código no lleva
I, O, 0 ni 1".

### Q-11. [BAJA] [ESTABILIDAD] Barra de vida del código hardcodeada a 600 s

`WebLoginScreen.tsx:400` divide `qpSecondsLeft / 600` en vez de usar el `ttlSeconds`
que la API ya devuelve (`start/route.ts:48`).
**Propuesta**: guardar y usar `ttlSeconds` del response.

### Q-12. [BAJA] [ESTABILIDAD] `setTimeout(…, 600)` tras 'linked' sin cancelación

`WebLoginScreen.tsx:189`: si el componente se desmonta en esos 600 ms, la sesión se
aplica igual (setState post-unmount). Frágil.
**Propuesta**: cancelar el timer en el cleanup del effect.

### Q-13. [BAJA] [UI] Aviso de "solo español" incompleto

Solo se muestra para `en`/`pt` (`QvaPayProvider.tsx:192-195`); fr/de/ru/it no reciben
aviso.
**Propuesta**: toast para cualquier `language` que no empiece por `es`.

### Q-14. [BAJA] [SEGURIDAD] El webhook no valida el formato del `transaction_uuid`

`webhooks/qvapay/route.ts:64` valida presencia, no formato (a diferencia de `/status`
que usa `isValidQvaPayUuid`, `status/route.ts:70`). Un uuid arbitrario con firma válida
se persistiría sin límite de longitud.
**Propuesta**: reutilizar `isValidQvaPayUuid` en el webhook.

---

## 4. Mini-app Telegram

### T-1. [ALTA] [SEGURIDAD/ESTABILIDAD] Webhook de Telegram: Markdown sin escapar + `notes` sobrescrito

(a) `sendMessage` con `parse_mode: 'Markdown'` interpola `username` sin escapar
(`webhooks/telegram/route.ts:101,129,132`): un username con `_`/`*` provoca 400 de la
API de Telegram y **el mensaje no se entrega** sin que nadie lo sepa (el resultado del
fetch se ignora). (b) `activateLicense` (líneas 156-166) sobrescribe `notes` de la
licencia existente: si tras un pago Stars el admin activa manualmente (MANUAL borra
`stars_charge:`), un reintento del webhook pasa el chequeo de idempotencia y **extiende
+1 año duplicado**.
**Propuesta**: escapar Markdown (o enviar sin `parse_mode`), comprobar `res.ok` de
`sendMessage`; columna dedicada `chargeId` en `License` (o prefijo preservado) en vez
de `notes` como clave de idempotencia compartida.

### T-2. [MEDIA] [UI] Integración del tema Telegram mínima y desincronizada

`TelegramProvider.tsx:211-212` fija `setHeaderColor('#0f172a')/setBackgroundColor('#ffffff')`
una sola vez: el oscuro **no coincide** con el fondo real de la app
(`oklch(0.13 0.025 280)` ≈ #171329, `globals.css:73`) → costura de color visible arriba;
no se lee `themeParams` ni se escucha `themeChanged` → cambio de tema en caliente deja
el header desincronizado.
**Propuesta**: escuchar `themeChanged` y recalcular con el `--background` real;
opcionalmente mapear `themeParams` a variables CSS.

### T-3. [MEDIA] [UI] APIs nativas de Telegram sin usar

Sin `BackButton` nativo (el back de Android en la mini-app retrocede el WebView y
pierde el estado del SPA), sin `enableClosingConfirmation` (un swipe accidental cierra
y pierde formularios), sin `HapticFeedback` (`haptics.ts:60-105` no cubre Telegram →
sin hápticos en el canal), sin manejo de `viewportChanged`. Contraste fuerte con
QvaPayProvider, que sí cablea todo esto.
**Propuesta**: en `TelegramProvider`, wiring de `BackButton.show()/onClick → goBack()`
+ doble-pulsación para `close()`; `enableClosingConfirmation()` con formulario activo;
rama `HapticFeedback.occurred()` prioritaria en `haptics.ts`.

### T-4. [MEDIA] [ESTABILIDAD] Conflictos de sync invisibles para el usuario

En el replay del outbox, `engine.ts:271-275` solo hace `console.warn` y `engine.ts:336-342`
emite `palomagest-synced` con conteo de fallos, pero **ningún componente escucha ese
evento** (verificado por grep). Tras reconectar, datos que el usuario creyó guardados
pueden revertirse silenciosamente.
**Propuesta**: listener global (Header o provider pequeño) con toast/banner
"N cambios no se pudieron sincronizar" + detalle en Configuración.

### T-5. [MEDIA] [UI] Bug CSS en la barra de progreso del OnboardingWizard

`OnboardingWizard.tsx:126-130` genera `` `${s.color} / 0.2)` `` → CSS inválido
(`oklch(…) / 0.2)` con paréntesis suelto) también en `boxShadow` y `border`: el
indicador de progreso del onboarding de **todo usuario nuevo** se ve roto (sin fondo,
glow ni borde). `BottomNav.tsx:137` hace el replace correctamente
(`color.replace(')', ' / 0.1)')`) — es un descuido.
**Propuesta**: aplicar el mismo patrón `s.color.replace(')', ' / 0.2)')`.

### T-6. [BAJA] [UI] Botones solo-icono sin `aria-label` y hojas sin semántica de diálogo

"+" de `MiPalomarScreen.tsx:248-254", "✕" de chips del wizard (`OnboardingWizard.tsx:162,179`),
hoja "Más" (`BottomNav.tsx:224-333`) y wizard full-screen sin Dialog → sin focus-trap,
sin ESC, sin `aria-modal`.
**Propuesta**: aria-labels en icon-buttons; migrar hojas a `ui/drawer` (Radix).

### T-7. [BAJA] [ESTABILIDAD] Listener `appUrlOpen` sin remover

`AuthProvider.tsx:332-385`: el listener de `@capacitor/app` nunca se elimina (cleanup
solo pone `disposed = true`; sin `handle.remove()`), al contrario de `SyncProvider` y
`AndroidBackHandler` que lo hacen bien. Inocuo hoy (provider raíz), pero es el patrón
exacto que el checklist manda vigilar.
**Propuesta**: guardar el handle y removerlo en cleanup.

---

## 5. Web / PWA

### W-1. [ALTA] [ESTABILIDAD] Crash reproducible por URL: `?screen=` sin validar

`SplashScreen.tsx:42-45` hace `navigate(screenParam as never)` con el parámetro de URL
**sin validar** contra la unión `Screen`; `AppShell.tsx:260` indexa
`screenComponents[currentScreen]` → `undefined` para valores no reconocidos → error de
render → pantalla global de error; y al recargar, el parámetro sigue en la URL →
**bucle de crash** para cualquier usuario registrado que abra
`/?screen=cualquiercosa` (los shortcuts de la PWA del manifest usan este parámetro).
**Propuesta**: lista blanca `const VALID_SCREENS: Screen[]` antes de navegar + fallback
en AppShell si el componente no existe.

### W-2. [ALTA] [ESTABILIDAD] Sin error boundaries por pantalla

No existe `error.tsx` en `src/app` ni clase `ErrorBoundary` en todo `src` (verificado):
el único límite es `global-error.tsx`, que desmonta la app entera. Un dato corrupto del
espejo Dexie o un render defectuoso en un módulo tumba el shell completo.
**Propuesta**: boundary con fallback "esta pantalla falló, volver al inicio" envolviendo
`<CurrentScreenComponent />` (`AppShell.tsx:350`) + `error.tsx` de ruta.

### W-3. [ALTA] [RENDIMIENTO/UI] Cero code-splitting: ~30 pantallas en el chunk inicial

`AppShell.tsx:32-52` importa estáticamente el mapa `screenComponents` completo;
`EstadisticasScreen.tsx:31-45` importa recharts estáticamente; **no hay ni un
`next/dynamic`/`React.lazy` en todo `src`** (verificado por grep). Recharts +
framer-motion + dnd-kit + embla + todos los módulos (Admin incluido) pagan en el
arranque, pesado para el WebView de Telegram y para 3G.
**Propuesta**: `next/dynamic` con `ssr:false` + skeleton para pantallas pesadas
(estadísticas, admin, competiciones) o migrar el mapa a imports dinámicos.

### W-4. [MEDIA] [ESTABILIDAD/PWA] Flujo de actualización del Service Worker poco fiable

`next.config.ts:195-204` no define `skipWaiting`/`clientsClaim`/`fallbacks`;
"Actualizar Ahora" = `location.reload()` (`UpdateDialog.tsx:282-295`): con el SW
esperando (comportamiento por defecto de workbox), el reload puede servir el precache
viejo — el usuario "actualiza", la versión se marca como vista y sigue con código
antiguo. Además `public/offline.html` existe pero **no está cableado** como fallback
(verificado por grep) → navegación offline a página no cacheada muestra el error del
navegador.
**Propuesta**: `workboxOptions: { skipWaiting: true, clientsClaim: true }` +
`fallbacks: { document: '/offline.html' }` + recargar en `controllerchange`;
retirar `aggressiveFrontEndNavCaching`/`cacheOnFrontEndNav` (hoy casi inertes pero
semántica agresiva heredada).

### W-5. [MEDIA] [UI/SEO] Sin metadatos sociales (OG/Twitter)

`layout.tsx:44-88` define title/description/manifest/icons pero **no hay `openGraph` ni
`twitter`** ni imagen OG: al compartir el enlace en un chat de Telegram (canal principal
del producto) no se genera tarjeta de vista previa.
**Propuesta**: bloque `openGraph` (title, description, url, `images:
['/og-image.png']` 1200×630, locale es) + `twitter: card summary_large_image`.

### W-6. [MEDIA] [CALIDAD] `@tanstack/react-query` declarado y jamás usado; patrones de fetching inconsistentes

Verificado: 0 usos de `useQuery/QueryClient` en `src/`. Todo el fetching es manual
`apiFetch` + `useState/useEffect` sin retry/deduplicación/cancelación, y cada pantalla
reimplementa loading/error/offline: offline, `MiPalomarScreen.tsx:156-163` muestra el
espejo local **sin** `StaleDataBanner`, mientras Competiciones/CompraVenta sí lo
muestran.
**Propuesta**: decidir — adoptar QueryClient con `retry` moderado y `onlineManager`
para unificar, o eliminar la dependencia muerta y extraer un hook `useAppQuery` común
(cache-first + banner offline homogéneo).

### W-7. [MEDIA] [UI] Splash de 3 s fijos en cada arranque en frío

`SplashScreen.tsx:61` (`setTimeout(..., 3000)`) aunque la sesión ya esté restaurada:
penaliza el TTI percibido en cada recarga y reapertura de la mini-app.
**Propuesta**: salir en cuanto `AuthProvider` resuelva (`isLoading === false`) con
mínimo visual de ~800-1200 ms.

### W-8. [BAJA] [UI] Manifest PWA: `orientation: "portrait"` y sin screenshots

Bloquea la PWA instalada en apaisado (tablet/escritorio estrecho) pese a que el layout
soporta 1400 px (`globals.css:371-374`); `screenshots: []` empobrece el prompt de
instalación.
**Propuesta**: quitar orientation (o `any`) + añadir 1-2 screenshots.

### W-9. [BAJA] [UI] Empty state de Mi Palomar indiferenciado

`MiPalomarScreen.tsx:303-317` muestra "Sin Resultados… tus filtros" también cuando el
usuario **no tiene ninguna paloma** (primera visita), sin CTA de creación.
**Propuesta**: distinguir `stats.total === 0 && !searchQuery` → bienvenida con botón
"Añade tu primera paloma".

### W-10. [BAJA] [SEGURIDAD] JWT en localStorage + usuario cacheado sin validar shape

Se guarda el JWT (`palomagest-web-token`, `api.ts:15`) y el usuario JSON sin validar el
shape en el fallback offline (`AuthProvider.tsx:226-231`); el JWT es robable por XSS
(mitigado por CSP, que conserva `'unsafe-inline'`).
**Propuesta**: validar shape del usuario cacheado; medio plazo: rotación de token o
cookie httpOnly si algún día la arquitectura lo permite.

### W-11. [BAJA] [CALIDAD] Doble sistema de toasts montado

`layout.tsx:109-110` monta `<Toaster/>` (Radix) + `<SonnerToaster/>`; el sistema Radix
(`hooks/use-toast.ts`, `ui/toaster.tsx`) no tiene consumidores (todo usa `sonner`, 24
archivos) → peso muerto.
**Propuesta**: eliminar el Toaster Radix y su hook.

---

## 6. APK Android

### A-1. → ver C-1 (keystore en historial git)

### A-2. [ALTA] [SEGURIDAD] El updater no valida integridad ni esquema del APK antes de instalarlo

`ApkUpdaterPlugin.java:119-148` (download) acepta cualquier `url` del JS sin comprobar
`https://` (DownloadManager corre en el proceso del sistema; la política cleartext del
manifest NO lo limita) y sin verificar checksum; `install()` (273-284) acepta un
`fileUri` arbitrario del WebView. Hoy la URL viene de `/api/release` (GitHub vía HTTPS),
pero un XSS en el WebView, una respuesta de API comprometida o el fallback por patrón
(`route.ts:75`) dejarían inyectar una URL arbitraria; la única defensa restante es la
verificación de firma de Android — anulada por C-1.
**Propuesta**: en Java, rechazar URLs no-`https` + allowlist de hosts (`github.com`,
`objects.githubusercontent.com`); publicar el **SHA-256** del asset en los metadatos del
release y verificarlo en el plugin antes de `install()`; restringir `install()` a
ficheros bajo `getExternalFilesDir`.

### A-3. [ALTA] [UI] Splash doble: ~6 s fijos hasta contenido usable en cada arranque frío

`capacitor.config.ts:37` fija `launchShowDuration: 3000` (splash nativo estático) y
después `SplashScreen.tsx:61` añade otros 3000 ms → el arranque percibido de la APK es
el doble que en web. Se agrava con A-4 (sin splash adaptativo Android 12+ → doble
flash: splash del sistema + splash de Capacitor).
**Propuesta**: `launchAutoHide: false` + `SplashScreen.hide()` desde el cliente cuando
React esté listo; reducir el timer a ~1.200 ms o condicionarlo a la restauración de
sesión (ver W-7).

### A-4. [ALTA] [ESTABILIDAD] La APK no tiene ninguna observabilidad de errores

`next.config.ts:207-214` documenta que el export estático excluye la instrumentación de
Sentry y no existe puente nativo de crashes: el canal de distribución principal (con
auto-update) es **invisible** si una release rompe algo en el WebView.
**Propuesta**: hornear el DSN de cliente también en el build móvil (la CSP web ya
permite `ingest.sentry.io`; el WebView local no aplica CSP de headers) o un
`window.onerror` mínimo que reporte vía `/api`.

### A-5. [MEDIA] [UI] Teclado probablemente tapa los formularios

`AndroidManifest.xml:10-16` no declara `windowSoftInputMode="adjustResize"` ni existe
plugin `@capacitor/keyboard`; con edge-to-edge de targetSdk 36 (`variables.gradle:4`)
el comportamiento por defecto suele ser pan → inputs cubiertos por el teclado en Alta
de Paloma/Captura/Tratamientos.
**Propuesta**: `adjustResize` en el manifest + plugin Keyboard (resize: native),
verificando insets con `--app-safe-bottom`.

### A-6. [MEDIA] [UI] Config `SystemBars` muerta: estilo de la status bar a merced del sistema

`capacitor.config.ts:33-35` referencia SystemBars, pero el plugin no está instalado
(`package.json`/`capacitor.build.gradle:11-14` solo incluyen app+haptics): con sistema
en claro, iconos oscuros sobre el tema oscuro de la app.
**Propuesta**: instalar el plugin y fijar el estilo en runtime, o eliminar la config.

### A-7. [MEDIA] [ESTABILIDAD] Scripts de terceros bloqueantes que la APK no necesita

`layout.tsx:118-132` carga `telegram-web-app.js` y `qvapay sdk-sim.js`
`beforeInteractive` también en el bundle estático de la APK: latencia de arranque +
dependencia de red para puentes que en el shell nativo no existen (verificado en
producción: el console log de telegram-web-app se dispara en cualquier web). *(Se
solapa con Q-14/I-7.)*
**Propuesta**: script inline pre-hidratación que detecte `window.Capacitor`/origen y
cargue condicionalmente, o layouts separados para el export móvil.

### A-8. [BAJA] [SEGURIDAD] El JWT vuelve a la APK por deep link de esquema custom

`AndroidManifest.xml:27-32` (`palomagest://auth#…token`): cualquier app puede registrar
el mismo esquema y disputar el enlace. Riesgo acotado (sideload), y ya existe el patrón
correcto en el repo (canje por código efímero de `QvaPayLinkCode`).
**Propuesta**: canjear el deep link por un código de un solo uso y obtener el token
vía POST.

### A-9. [BAJA] [ESTABILIDAD] Leak de receivers en ApkUpdaterPlugin

Cada `download()` (196-201) registra un `BroadcastReceiver` nuevo sin desregistrar el
anterior (solo se limpia en `handleOnDestroy`, 325-335).
**Propuesta**: unregister tras `ACTION_DOWNLOAD_COMPLETE` o receiver único.

### A-10. [BAJA] [ESTABILIDAD] Sin mecanismo de rollback ni kill-switch de releases

El updater solo avanza (`isNewerVersion`, `apk-updater.ts:67-77`): una release
defectuosa permanece instalada hasta que se publique una superior.
**Propuesta**: pin de tag "stable" en `/api/release` para poder degradar la URL
servida sin re-publicar APK.

### A-11. [BAJA] [PROCESO] Release 100% manual con triple versión manual

`versionCode 40200`/`versionName` (`build.gradle:10-11`), `APP_VERSION`
(`version.ts:14`) y CHANGELOG se bump-ean a mano; el APK se firma en la máquina del
desarrollador sin job de CI. Un olvido rompe la cadena de update.
**Propuesta**: script de release que sincronice las tres fuentes y valide
`aapt2 dump badging` antes de publicar el asset.

### A-12. [BAJA] [MANTENIMIENTO] `android-staging/ApkUpdaterPlugin.java` es copia byte-idéntica del plugin vivo

Riesgo de edición divergente (verificado con diff).
**Propuesta**: eliminarla y señalar la ruta real en un README.

---

## 7. Infraestructura, sync y proceso (transversal)

### I-1. → ver C-2 (dependencias vulnerables)

### I-2. → ver C-3 (paywall solo cliente)

### I-3. [ALTA] [ESTABILIDAD] Timeout global de fetch (cubre Q-2 y parte de W)

Sin `AbortSignal` en `apiFetch` (`api.ts:111-114`): una conexión a medias congela el
motor de sync para siempre — el flag `syncing` (`engine.ts:300-308`) nunca se libera y
todos los disparadores posteriores (5 min, visibilidad, reconexión) salen por el guard
hasta reiniciar la app. En el servidor, las llamadas a api.qvapay.com cuelgan hasta el
`maxDuration`.
**Propuesta**: `AbortSignal.timeout(15_000)` por defecto en `apiFetch` (cancelable por
llamada) + `AbortSignal.timeout(10_000)` en `qvapay.ts`; tratar `AbortError` como fallo
transitorio (el outbox ya lo cubre).

### I-4. [ALTA] [ESTABILIDAD] `/api/sync/push`: 3+ queries secuenciales por op sin transacción

`sync/push/route.ts:895-955`: por op → `findUnique` de idempotencia (l.908) + apply +
`syncOpLog.create` (l.945); con batches de 25 ops (`engine.ts:236`) son ~75-100
round-trips secuenciales a Neon por request, sin `$transaction` (una muerte a mitad
deja el batch parcialmente aplicado — la idempotencia salva datos pero repite trabajo).
El cron `monthly-snapshot/route.ts:52-61` (N usuarios × 8 counts) y
`process-pending/route.ts:43-128` repiten el patrón N+1.
**Propuesta**: pre-chequeo con un solo `findMany({clientOpId IN [...]})`, agrupar los
`syncOpLog.create` en `createMany`, `$transaction` por batch; `take` + lotes en los crons.

### I-5. [MEDIA] [ESTABILIDAD] Migraciones dentro del build de Vercel contra producción

`package.json:18` (`vercel-build: prisma generate && prisma migrate deploy && next
build`): una migración no retrocompatible se aplica mientras el deploy anterior sigue
sirviendo tráfico → ventana de 500 en producción; un fallo de migración bloquea el
deploy entero.
**Propuesta**: separar `migrate deploy` en un paso previo orquestado (Action con gate)
y adoptar expand-contract para cambios destructivos.

### I-6. [MEDIA] [SEGURIDAD] Backups semanales, sin cifrar, sin prueba de restauración

`neon-backup.yml:23-26` (domingos 03:00 UTC) → `pg_dump` como artifact de GitHub
(retención 90 días) con hashes de contraseñas y PII, accesible a colaboradores, sin
cifrado adicional; RPO de hasta 7 días.
**Propuesta**: diario (o Neon history retention como mecanismo primario), cifrar el
dump (age/gpg) antes de subirlo, y test de restauración automatizado mensual.

### I-7. [MEDIA] [SEGURIDAD/RENDIMIENTO] `sdk-sim.js` de qvapay.com `beforeInteractive` para todos los visitantes

`layout.tsx:129-132`: script bloqueante de un tercero para usuarios web/APK/Telegram
que jamás lo necesitan (coste real en conexiones lentas) y superficie de supply-chain:
si se comprometiera, define `window.QvaPay` y altera `detectPlatform()`
(`platform.ts:49`).
**Propuesta**: cargarlo condicionalmente (indicios de simulador/params de dev) o
diferirlo a `afterInteractive` en producción. La doc oficial de QvaPay confirma que
puede quedarse en producción, pero no que deba ir `beforeInteractive`.

### I-8. [MEDIA] [ESTABILIDAD] Outbox: head-of-line blocking + reintentos infinitos sin progreso

`engine.ts:244-291`: si un batch falla a nivel de request (400/429/5xx), el loop hace
`break` y los batches posteriores nunca se intentan; `attempts` solo crece en errores
por-op → un fallo persistente de request se reintenta cada ciclo sin contador ni aviso.
**Propuesta**: incrementar `attempts` también en fallo de batch (descartar tras N) o
continuar con el siguiente batch si el error es de op individual; exponer ops
"dropped" en el panel de sync.

### I-9. [MEDIA] [ESTABILIDAD] `SyncOpLog` crece sin límite

Una fila por op aplicada de cada usuario (`schema.prisma:933-943`); el único borrado
es el reset de cuenta (`settings/reset/route.ts:100`).
**Propuesta**: cron mensual que purge filas con `createdAt > 90 días`.

### I-10. [MEDIA] [OBSERVABILIDAD] Sin healthcheck ni alertas

No existe `/api/health` (verificado); el CI no notifica fallos a nadie; el paso del
cron de notificaciones trata HTTP no-200 como "WARN" saliendo con exit 0
(`notifications-cron.yml:65-69`) → un fallo silencioso pasa desapercibido
indefinidamente.
**Propuesta**: `/api/health` con ping a Neon; notificar fallos de CI vía el bot de
Telegram existente; que el paso del cron falle en non-2xx.

### I-11. [BAJA] [ESTABILIDAD] Pool pg sin `statement_timeout` y fan-out serverless

`db.ts:19-25`: `max: 10` por instancia lambda (N instancias concurrentes × 10 puede
rozar el límite de conexiones de Neon) y sin `statement_timeout` — una query lenta
cuelga el handler hasta el `maxDuration`.
**Propuesta**: `statement_timeout: 10000` en la config del Pool; valorar el driver
serverless de Neon.

### I-12. [BAJA] [CALIDAD] `zod` declarado sin uso; validación manual repetida en rutas

Verificado: 0 imports de zod en `src/` pese a estar en dependencies (y con advisorie
alta, C-2). Cada ruta QvaPay re-improvisa validación manual (correcta hoy, pero
repetitiva).
**Propuesta**: o adoptar zod schemas compartidos (`initData`/`code`/`uuid`) en las
rutas, o eliminar la dependencia.

### I-13. [BAJA] [CALIDAD] Código muerto adicional

`waitForQvaPayBridge` (`qvapay-client.ts:130-146`) sin consumidores; `language` del
contexto `useQvaPay` sin consumidores; `LINK_CODE_TTL_MINUTES/LINK_CODE_LENGTH` de
`qvapay.ts` sin uso en rutas; `Loader2` local en `LicenciaScreen` (624-626) distinto
del lucide estándar + imports muertos (`Info`, `XCircle`, `ChevronRight`).
**Propuesta**: eliminar o conectar (p. ej. `language` al futuro i18n).

### I-14. [BAJA] [PROCESO] `normalize-lockfile-dev.cjs` depende de disciplina manual

"Ejecutar SIEMPRE tras npm install" (líneas 10-11) sin hook ni CI.
**Propuesta**: check en CI que falle si el lockfile contiene entradas `devOptional`
sin `dev: true`.

### I-15. [BAJA] [UI/ACCESIBILIDAD] Tipografías mínimas generalizadas (transversal)

`text-[7px]/[8px]/[9px]` por debajo de umbrales legibles en BottomNav
(`BottomNav.tsx:125`), TelegramIdentityChoice (56, 74), WebLoginScreen (484),
QvaPayLoginCard (170-182) y más. Coincide con lo detectado en la revisión visual (§8).
**Propuesta**: mínimo 11-12 px para texto de lectura; auditar contraste en modo claro.

---

## 8. Revisión visual en navegador real (producción, 2026-11-10)

Pantallas: landing móvil 390 px, flujo `?src=qvapay` móvil, landing escritorio 1280 px
(capturas completas + análisis de visión + console/errors del navegador — 0 errores JS).

**Confirmado en código + visual:**

- **V-1. [ALTA] [UX]** El diálogo de novedades ("Novedades v4.2.0") aparece en la
  **landing pública para visitantes nuevos**: `UpdateDialog` se monta incondicional en
  `AppShell.tsx:325` y `checkVersion()` lo muestra cuando `seenVersion !== serverVer`
  — un visitante primera vez no tiene localStorage → modal bloqueante antes de ver el
  producto, con changelog técnico interno ("fix del cuello", "auditoría completa") y
  doble cierre indiferenciado (× vs "Recordarme después"). *Propuesta*: mostrar el
  diálogo solo a usuarios registrados (o tras el primer login), con copy orientado a
  beneficios.
- **V-2. [MEDIA] [UI]** Chips de seguridad del splash ("SESIONES REVOCABLES · TLS") a
  ~9-10 px gris sobre oscuro: casi ilegibles (consistente con I-15).
- **V-3. [MEDIA] [UI]** Icono ✕ del diálogo pequeño (~24 px) y de bajo contraste; área
  táctil por debajo de 44 px; bullets del changelog mezclan ✓ con emojis 📦/🔧.
- **V-4. [BAJA] [UI]** Tagline en inglés ("LOFT INTELLIGENCE") mezcla idiomas en un
  producto 100 % en español.
- **V-5. [VERIFICAR] [UI]** En la captura full-page de escritorio, las secciones bajo
  el hero aparecen "vacías" (posible artefacto de las animaciones `whileInView` de
  framer-motion en screenshot — al no hacer scroll nunca se revelan). Verificar en un
  navegador real con viewport alto que el contenido se revela y el contraste del
  header/CTA ("EMPEZAR AHORA" degradado rosa) es suficiente.

**Console limpio** (sin errores JS en las 3 pantallas), aunque confirma I-7/A-7:
`telegram-web-app.js` intenta postEvents en la web pública fuera de Telegram.

---

## 9. Plan de acción priorizado

### P0 — Esta semana (seguridad y bugs de alto impacto)

| # | Acción | Hallazgos | Esfuerzo |
|---|---|---|---|
| 1 | `npm audit fix` + paso de CI `npm audit --audit-level=high` + regenerar APK | C-2/I-1 | 0.5 d |
| 2 | Purgar keystore del historial git + rotar (con plan de reinstalación) | C-1/A-1 | 1 d |
| 3 | Guard de licencia server-side en escrituras + sync/push | C-3/I-2 | 1-2 d |
| 4 | Hardening ApkUpdaterPlugin (https + allowlist + SHA-256) | A-2 | 1 d |
| 5 | `AbortSignal.timeout` en apiFetch + qvapay.ts | I-3/Q-2 | 0.5 d |
| 6 | Whitelist de `?screen=` + fallback en AppShell | W-1 | 0.25 d |
| 7 | 401 con `reason` + re-login en vez de close en QvaPay | Q-1 | 0.5 d |
| 8 | Error boundary por pantalla | W-2 | 0.5 d |

### P1 — Próximas 2-3 semanas (después del veredicto de QvaPay)

| # | Acción | Hallazgos | Esfuerzo |
|---|---|---|---|
| 9 | Webhook Telegram: escapar Markdown + `chargeId` dedicado | T-1 | 0.5 d |
| 10 | Code-splitting de pantallas pesadas | W-3 | 1 d |
| 11 | Fix CSS OnboardingWizard + splash corto (web+APK) + SystemBars/teclado | T-5, W-7, A-3, A-5, A-6 | 1 d |
| 12 | UpdateDialog solo a registrados + a11y (labels, alert, áreas táctiles, tipografía mínima) | V-1, V-2, V-3, Q-6, Q-8, T-6, I-15 | 1-2 d |
| 13 | TelegramProvider: BackButton + closingConfirmation + hápticos + tema | T-2, T-3 | 1 d |
| 14 | SW: skipWaiting + fallbacks offline + retirar aggressive caching | W-4 | 0.5 d |
| 15 | Sentry en la APK (o window.onerror) + /api/health + alertas CI/cron | A-4, I-10 | 1 d |
| 16 | Push sync: batch idempotencia + createMany + transacción; crons con take | I-4 | 1 d |

### P2 — Mes siguiente

| # | Acción | Hallazgos |
|---|---|---|
| 17 | OG/Twitter cards + og-image | W-5 |
| 18 | Decidir react-query vs hook común (y quitar la dep muerta); banner offline homogéneo | W-6 |
| 19 | Polling de pago con tope/backoff + polling paralelo a payInvoice | Q-3, Q-7 |
| 20 | Backups diarios cifrados + test de restauración | I-6 |
| 21 | Migraciones fuera del build (Action con gate) | I-5 |
| 22 | Outbox: attempts por batch + ops dropped visibles + conflictos visibles al usuario | I-8, T-4 |
| 23 | Updater: rollback/kill-switch + receivers + release script | A-9, A-10, A-11 |
| 24 | Limpieza: zod, código muerto, doble toaster, android-staging, copys | I-12, I-13, W-11, A-12, Q-5, Q-9, Q-10, Q-11, Q-12, Q-13, Q-14, T-7, W-8, W-9, W-10, I-9, I-11, I-14 |
| 25 | Deep link por código efímero en APK | A-8 |

**Nota sobre el timing**: la mini-app QvaPay está **en revisión** (regla vigente: no
editar lo que el equipo está probando). Los P0 que tocan servidor/infra (1, 3, 5) y los
que tocan pantallas no-QvaPay (6, 8) pueden adelantarse; los que tocan la mini-app
(7, 11, 12, 13) conviene aplicarlos tras el veredicto, en un solo envío si piden
cambios.

---

## 10. Puntos fuertes (mantener)

1. **Aislamiento del riesgo QvaPay ejemplar**: todo el acceso a la plataforma vive en
   `qvapay.ts` (server) y `qvapay-client.ts` (client); webhook y `/status` comparten la
   misma activación idempotente.
2. **Contorno nativo QvaPay muy cuidado**: `Q.ready()` inmediato, script anti-flash
   `in-qvapay`, subtítulos para las 27 pantallas, back dinámico con doble-pulsación,
   `themeChanged` en caliente y cleanup impecable de listeners. *(Verificado además:
   la semántica merge de `header.set` — actions persisten entre pantallas — es correcta
   según la doc oficial.)*
3. **Google OAuth bien construido**: verificación server-side (aud/iss/email_verified),
   CSRF doble-submit, token en fragment, historial limpio, deep-link a la APK.
4. **Motor offline serio**: outbox idempotente, optimista con revert solo en 4xx, wipe
   por cambio de cuenta, versionado aditivo de esquema Dexie.
5. **Esquema Prisma con indexación seria**: compuestos `[userId, updatedAt]` para el
   pull delta, uniques de idempotencia, soft-deletes replicables.
6. **`AndroidBackHandler` ejemplar** y `build-mobile.mjs` blindado; permisos Android
   mínimos, `allowBackup=false`, sin cleartext.
7. **Disciplina de hidratación**: `useSyncExternalStore` con server-snapshot en todas
   las tiendas externas — cero patrones de setState síncrono en effect.
8. **Cobertura de pruebas excepcional** (337 unit + 13 E2E de flujos en CI) y humo
   diario de producción.

---

## 11. Verificado sin problema (además de lo ya auditado en F7/v4.2.0)

- Acciones del header de QvaPay: **persisten** entre pantallas (la doc oficial confirma
  que `set` solo cambia lo que se envía) — el reporte inicial lo señalaba como riesgo,
  se descartó tras verificar.
- Console JS de las 3 pantallas públicas: **0 errores**.
- Webhook QvaPay y Telegram, rutas de licencia, linking por código: firmas, límites e
  idempotencia ya verificados en F7 — sin regresiones encontradas.
- `global-error.tsx`, `instrumentation*.ts` (Sentry web) y `StaleDataBanner` en
  Competiciones/CompraVenta: funcionan según lo diseñado.

---

*Fin del documento. Capturas de la revisión visual en `work/ui-*.png` (no se commitean).*

---

## 12. EJECUCIÓN DE LOS P0 — sesión 14 (2026-11-10, mismo día)

Los 8 P0 del §9 se ejecutaron el mismo día de la auditoría. El ítem 7 (Q-1,
re-login en vez de close ante 401 en QvaPay) queda deliberadamente
diferido al veredicto de la revisión, como recomienda la nota de timing.

| # | Acción | Estado | Commit |
|---|---|---|---|
| 1 | `npm audit fix` + paso CI `npm audit --audit-level=high` | ✅ Ejecutado | c55684a |
| 2 | Purga de keystore del historial + rotación | ✅ Ejecutado | (ver abajo) |
| 3 | Guard de licencia server-side (38 métodos de escritura) | ✅ Ejecutado | e65c0b6 |
| 4 | Hardening ApkUpdaterPlugin (https + allowlist + SHA-256 + confinamiento) | ✅ Ejecutado | 48ef85c |
| 5 | `AbortSignal.timeout`: apiFetch 30 s, upload 120 s, sync 60 s, QvaPay 10 s | ✅ Ejecutado | 28d0f30 |
| 6 | Whitelist de `?screen=` + fallback dashboard | ✅ Ejecutado | 2016510 |
| 7 | 401 con reason + re-login en QvaPay (Q-1) | ⏸ Diferido al veredicto | — |
| 8 | Error boundary por pantalla (ScreenErrorBoundary) | ✅ Ejecutado | 2016510 |

Detalle de la purga (P0-2, ampliado por un hallazgo nuevo):

- **Hallazgo nuevo durante la ejecución** (no detectado por la auditoría
  original): además de la keystore, el historial contenía **`.env.local`
  con credenciales reales** (commits 5bafc5a y 8378dfa: DATABASE_URL,
  TELEGRAM_BOT_TOKEN, BLOB_READ_WRITE_TOKEN) y **`.next/dev/cache/` de
  Turbopack (288 objetos, ~90 MB por blob)** con esos mismos valores
  embebidos — el 89 % del tamaño del repo (103.6 MiB).
- Verificación de vida de los secretos filtrados contra producción
  (Vercel, comparación sin exponer valores): DATABASE_URL **ya rotado**
  tras el leak; BLOB_READ_WRITE_TOKEN **eliminado** de producción (muerto);
  VERCEL_OIDC_TOKEN caducado; **TELEGRAM_BOT_TOKEN sigue VIVO — es el
  mismo valor de producción** → ROTACIÓN PENDIENTE por el dueño vía
  @BotFather (revoke + nuevo token + actualizar env en Vercel). Es la
  única acción manual que queda de todo el P0.
- `git filter-repo --invert-paths` sobre 4 rutas: la keystore, su
  properties, `.env.local` y `.next/`. Force push (main + tags v4.1.0,
  v4.2.0). Todos los SHA del historial cambiaron — los SHA citados en
  este documento son los ORIGINALES de antes de la purga (referencia
  histórica).
- **Nota GitHub**: tras el force push, los commits antiguos siguen
  accesibles por SHA directo durante un tiempo (objetos inalcanzables
  que GitHub retiene hasta su GC — días/semanas; se puede pedir GC
  inmediato a Soporte). Por eso la ROTACIÓN de credenciales es la
  defensa real: keystore rotada, DATABASE_URL ya rotada, BLOB muerto;
  falta el TELEGRAM_BOT_TOKEN (acción del dueño).
- Keystore nueva: `palomagest-release-v2.jks` (RSA-4096, PKCS12, 30 años,
  alias `palomagest`, huella SHA-256 `2F:16:CA:7B:56:53:0A:75:AF:6B:2C:5F:
  01:1F:04:FA:96:C5:D7:14:EB:F4:13:84:AE:E5:A0:04:92:EE:7F:2A`), entregada
  al dueño FUERA del repo con sus contraseñas aleatorias. La próxima APK
  se instala como aplicación nueva (firma distinta).
- Repositorio: de ~104 MiB a pocos MiB; los clones existentes deben
  re-clonarse (historial incompatible).

Notas de la ejecución:

- C-2: `next` 16.1.1→16.4.6, `@sentry/nextjs` 10.73→10.78.0, `zod`
  4.0.2→4.6.7, `sharp`→0.35.5. Quedan 5 moderadas (glob/minimatch,
  transitivas de dev) sin fix semver — no bloquean CI (`--audit-level=high`).
- C-3: el guard responde **402 LICENSE_REQUIRED** con mensaje accionable;
  lecturas y flujos de auth/licencia/pago quedan libres. Caché: positivo
  5 min / negativo 60 s, invalidada por las 5 vías de activación
  (webhook QvaPay, consulta de estado, Telegram Stars, validación manual,
  aprobación admin). `/api/license/status` ahora usa el MISMO cálculo del
  trial (fuente única en `src/lib/license-guard.ts`).
- A-2: además de lo listado, `install()` quedó confinado por canonical
  path al directorio privado de descargas y el `fileName` se sanea. El
  digest llega de `asset.digest` de la API de GitHub cuando existe;
  el respaldo local de `/api/release` va sin digest (descarga permitida,
  sin verificación — nunca bloqueada).
- **Tests de regresión del guard** (commit posterior): 14 tests en
  `src/lib/__tests__/license-guard.test.ts` — computeTrialInfo (activo/
  vencido/fallback), requireActiveLicense (permitir/denegar/inexistente),
  caché (negativo cacheado, invalidación tras pagar, aislamiento por
  usuario) y rutas con trial vencido (POST pigeons/breedings/sync/push/
  upload → 402 ANTES de tocar la capa de datos, con Proxy que explota
  si se accede). Vitest final: **351/351**.
- Verificación local antes del push: `tsc --noEmit` OK, ESLint OK,
  vitest 351/351, build de producción compilado. CI GitHub: success
  (runs 118–122). Deploys Vercel READY; humo de producción tras el
  deploy: portada 200, webhook QvaPay fail-closed 401, escrituras sin
  auth → 401. Coherencia del outbox offline con el 402: el engine hace
  `break` (conserva las ops) — sin pérdida de datos; tras pagar, la
  invalidación de caché permite el flush normal.

---

## 13. EJECUCIÓN DE LOS P1 NO-MINI-APP — sesión 15 (2026-11-10)

La mini-app sigue `review/waiting_on:qvapay` (sin mensajes nuevos del equipo
al momento de ejecutar). Conforme a la nota de timing del §9, se ejecutaron
los P1 que NO tocan pantallas del canal QvaPay: **9, 14, 15 y 16**. Los que
sí las tocan (10-13) esperan el veredicto para ir en un solo envío si piden
cambios.

| # | Acción | Estado | Detalle |
|---|---|---|---|
| 9 | Webhook Telegram: escapar Markdown + chargeId dedicado (T-1) | ✅ | ver abajo |
| 10 | Code-splitting de pantallas pesadas (W-3) | ⏸ post-veredicto | toca pantallas |
| 11 | Fix CSS OnboardingWizard + splash + SystemBars/teclado | ⏸ post-veredicto | toca pantallas |
| 12 | UpdateDialog solo a registrados + a11y | ⏸ post-veredicto | toca pantallas |
| 13 | TelegramProvider: BackButton + closingConfirmation + hápticos | ⏸ post-veredicto | toca pantallas |
| 14 | SW: skipWaiting + fallbacks offline + retirar aggressive caching (W-4) | ✅ | ver abajo |
| 15 | Sentry en la APK + /api/health + alertas CI/cron (A-4, I-10) | ✅ | ver abajo |
| 16 | Push sync: batch + createMany; crons con take (I-4) | ✅ | ver abajo |

Detalle técnico:

- **T-1(b) — idempotencia Stars**: en vez de una columna nueva en `License`
  (migración + races find-then-act), el cargo Stars se **reclama atómicamente**
  en la tabla `qvapay_charges` existente (patrón F5) con la clave prefijada
  `stars:<charge_id>` — el unique constraint decide la carrera. El rastro
  histórico en `licenses.notes` (`stars_charge:<id>`) se respeta como respaldo
  para pagos pre-fix: un reintento tardío de un cargo VIEJO tampoco re-extiende.
  Sin `telegram_payment_charge_id` el pago se ignora (fail-closed). `notes`
  queda como trazabilidad; la autoridad es el reclamo. Comentarios del schema
  actualizados (solo documentación, sin migración).
- **T-1(a) — Markdown**: nuevo helper `src/lib/telegram-notify.ts`
  (`escapeTelegramMarkdown` + `sendTelegramMessage` con check de `res.ok`).
  Escapados TODOS los valores dinámicos que se interpolan hoy: username y
  notas (solicitud de licencia), username (comando /activar), título y cuerpo
  de notificaciones (llevan nombres de palomas). Adoptado por webhook,
  request/approve y process-pending — el fetch suelto duplicado desaparece.
- **W-4 — Service Worker**: `skipWaiting`+`clientsClaim` en workboxOptions,
  `fallbacks: { document: '/offline.html' }`, reload en `controllerchange`
  con guard de una sola vez en UpdateDialog, retirados
  `cacheOnFrontEndNav`/`aggressiveFrontEndNavCaching`. El build local
  confirma en su salida: *"This app will fallback to these precached routes
  … Documents (pages): /offline.html"* y el `sw.js` generado contiene
  `skipWaiting()`/`clientsClaim()`. Trade-off documentado en el propio
  config: página abierta durante un cambio de versión + chunk renombrado →
  ScreenErrorBoundary (P0-W2) ofrece recargar.
- **A-4 — Sentry APK**: etiqueta `platform` (apk/web/telegram/qvapay) en
  `instrumentation-client.ts` (detección por window.Capacitor/QvaPay/Telegram
  ANTES del init); `build-mobile.mjs` avisa fuerte si
  `NEXT_PUBLIC_SENTRY_DSN` no está en el entorno del build móvil. El DSN de
  cliente ya existe en Vercel (production) y es público por diseño; el WebView
  local no aplica CSP de headers → sin cambios de CSP.
- **I-10 — health/alertas**: `GET /api/health` (SELECT 1 a Neon, 200/503);
  workflow nuevo `health-monitor.yml` (cada 30 min, tolera 2 reintentos,
  alerta por bot); pasos "Alertar fallo por Telegram" en los 3 jobs del CI
  (quality, e2e-flows, e2e producción); el cron de notificaciones ahora
  **falla en non-2xx** (antes WARN + exit 0). **Acción del dueño**: añadir
  `TELEGRAM_BOT_TOKEN` (el ROTADO por @BotFather — ver P0-C1) y
  `ADMIN_TELEGRAM_ID` en GitHub → Settings → Secrets → Actions. Sin ellos
  todo sigue funcionando; solo no llega la alerta al chat.
- **I-4 — sync/crons**: push con pre-chequeo `findMany IN [...]` del batch
  completo + dedup de clientOpId dentro del batch + `createMany` único con
  fallback op-a-op (carrera → `replayed`, semántica idéntica). **No** se
  envolvió el batch en `$transaction` interactivo: `cancelTreatmentPlans`
  (llamada por applyTreatmentOp) abre su propia transacción anidada y en
  Neon serverless un batch largo arriesga timeout/deadlock — la red de
  idempotencia (unique del oplog + applies convergentes) se mantiene como
  garantía, igual que antes. `monthly-snapshot`: lotes take 50 + cursor,
  groupBy de estados de paloma (3 counts → 1), transacciones agregadas en
  BD, presupuesto 24 s con `stoppedEarly` (rerun completa: upsert
  idempotente). `process-pending`: lotes de 100 + presupuesto 22 s.
- **Verificación**: tsc 0 errores · ESLint 0 · **vitest 364/364** (+13 tests
  nuevos en `src/lib/__tests__/telegram-notify.test.ts`: escape de Markdown,
  reclamo Stars, compatibilidad QvaPay, rastro histórico) · build de
  producción compilado (el paso TS del build local muere por OOM del sandbox,
  conocido; CI corre el build completo) · YAML de los 4 workflows validado.

**Incidencia post-push (P1)**: el deployment de Vercel del commit `8a9feea`
quedó **bloqueado por Vercel** ("Deployment was blocked" a las 08:01 UTC,
32 min después de un deploy exitoso del P0, sin builds concurrentes y con
los 14 deployments previos del proyecto en success). Se reintentó con un
push (`79f0fa3`, 08:27 UTC) y volvió a bloquearse **al instante** (sin
llegar a compilar) → bloqueo a nivel de CUENTA (uso/plan del período), no
del código: el CI del commit es verde (build de producción OK, run 124) y
el mismo código compila localmente. Producción sigue sirviendo el deploy
P0 (portada 200, /api/version 200, webhook fail-closed 401) — **no hay
outage**, solo que el P1 aún no está en producción. **Acción del dueño**:
abrir el dashboard de Vercel → Deployments (verá el bloqueo y su razón
exacta — en plan Hobby suele ser límite de uso del período) → Usage para
confirmar la cuota → Redeploy del último commit (o esperar al reinicio
del ciclo). Todos los commits del P1 ya están en `main` y desplegarán
apenas se levante el bloqueo.

**Hallazgo menor durante el humo** (se corrige en el mismo P1): 10 rutas
de escritura validaban el body ANTES del chequeo de auth — un llamador sin
sesión recibía feedback de validación (400 "El nombre es obligatorio") en
vez del 401 fail-fast (los datos SÍ estaban protegidos: el auth siempre
precedía a toda escritura). Corregido moviendo el bloque auth+licencia al
inicio del handler en pigeons, breedings (+state), captures, treatments
(+pigeons), transactions, configurable-lists y settings import/reset.
