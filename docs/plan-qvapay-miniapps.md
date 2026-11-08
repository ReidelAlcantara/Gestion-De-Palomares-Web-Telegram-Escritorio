# Plan Maestro — PalomaGest en QvaPay: mini-app, autenticación propia y monetización

> **Documento de planificación técnica y de producto**
> Versión del plan: 1.1 · Fecha: 2026-11-09 · Estado: v1.0 aprobada por el orquestador;
> v1.1 redefine F6 por decisión del orquestador: **la mini-app de Telegram SE MANTIENE**
> (login Telegram o QvaPay a elección); solo el escritorio se elimina
> Autores: Reidel Alcantara Castellano (orquestador) · GLM 5.3 (desarrollador compañero)
> Base: repositorio v4.2.0 (commit `8fd4857`), desplegado en `https://gestiondepalomares.cu`

---

## Tabla de Contenidos

1. [Resumen ejecutivo](#1-resumen-ejecutivo)
2. [Punto de partida: mapeo del repositorio (v4.2.0)](#2-punto-de-partida-mapeo-del-repositorio-v420)
3. [Aclaración de plataforma: QvaPay y qUSD](#3-aclaración-de-plataforma-qvapay-y-qusd)
4. [Directrices oficiales de QvaPay mini-apps (recopilación completa)](#4-directrices-oficiales-de-qvapay-mini-apps-recopilación-completa)
5. [Arquitectura objetivo](#5-arquitectura-objetivo)
6. [Cambios en el modelo de datos (Prisma)](#6-cambios-en-el-modelo-de-datos-prisma)
7. [Fases de implementación](#7-fases-de-implementación)
8. [Monetización y precios](#8-monetización-y-precios)
9. [Riesgos y mitigaciones](#9-riesgos-y-mitigaciones)
10. [Cronograma estimado](#10-cronograma-estimado)
11. [Decisiones abiertas para el orquestador](#11-decisiones-abiertas-para-el-Orquestador)
12. [Apéndice A: referencia rápida del SDK window.QvaPay y de la API](#apéndice-a-referencia-rápida-del-sdk-windowqvapay-y-de-la-api)
13. [Apéndice B: fuentes consultadas](#apéndice-b-fuentes-consultadas)

---

## 1. Resumen ejecutivo

**Objetivo**: insertar PalomaGest en el **marketplace de mini-apps de QvaPay**, con autenticación
exclusiva de QvaPay dentro de la mini-app, QvaPay + Google en web y APK, elección de **Telegram o
QvaPay** en la mini-app de Telegram (canal que SE MANTIENE), eliminación de la versión de
escritorio, y monetización **Free 30 días / Pro 1 qUSD (≈ 1 USD) al año** con equivalencia en
otras monedas según el cambio vigente.

**Estrategia en una frase**: conservar la SPA actual (que ya es agnóstica del canal gracias a
Zustand + motor offline Dexie) y añadir un cuarto "contorno de plataforma" — `qvapay` — junto a los
existentes, añadiendo QvaPay como identidad y vía de pago en TODOS los canales (en Telegram
convive con el login nativo; no lo reemplaza) y retirando los flujos de escritorio.

**Cifras clave del diagnóstico**:

| Aspecto | Estado actual | Implicación |
|---|---|---|
| Código | v4.2.0, 178 commits, 27 pantallas, 67 rutas API | Maduro; los cambios son quirúrgicos, no reescritura |
| Auth | Telegram initData + Google GIS + código de escritorio | QvaPay entra como cuarto método: único en la mini-app QvaPay, opción junto a Google en web/APK y junto a Telegram en la mini-app de Telegram |
| Modelo de datos | `User.telegramId` **requerido y único** | Migración Prisma imprescindible (Fase 1) |
| Monetización | Telegram Stars 500 XTR/año + manual + gift + trial 30 días | El patrón webhook→licencia ya existe: se replica con `create_invoice` de QvaPay |
| Infra | Vercel (dominio propio verificado) + Neon + Cloudinary + APK GitHub Releases | Sin cambios de infra; solo env vars y CSP nuevas |
| Acoplamiento a Telegram | 54 archivos (bien centralizados en 6 puntos duros) | **Se mantiene** (decisión 2026-11-09): convive con QvaPay; solo el acceso de escritorio por código se retira |

**Resultado esperado**: mini-app publicada en el catálogo de QvaPay (con opción a *featured*),
web y APK con login QvaPay + Google, mini-app de Telegram viva con login Telegram o QvaPay,
escritorio eliminado, y pago anual de 1 qUSD (QvaPay en todos los canales; Stars nativo en
Telegram) verificado por webhook firmado.

---

## 2. Punto de partida: mapeo del repositorio (v4.2.0)

### 2.1 Infraestructura verificada (8-nov-2026, con tokens de administración)

| Servicio | Recurso | Verificado |
|---|---|---|
| GitHub | `ReidelAlcantara/Gestion-De-Palomares-Web-Telegram-Escritorio` — **privado**, rama única `main`, 178 commits | ✅ token válido (usuario `ReidelAlcantara`, id 85856995) |
| Vercel | Proyecto `gestion-de-palomares-web-telegram-escritorio` (Next.js), último deploy **READY** | ✅ token válido (usuario `reidelalcantara`) |
| Dominio | `gestiondepalomares.cu` verificado + `www` → redirect al raíz | ✅ |
| Vercel env vars | 19 variables en producción (ver §2.4) — **no existe ninguna de QvaPay aún** | ✅ |
| Neon | Proyecto **`palomagest`** (id `damp-bird-76745436`, región `aws-us-east-1`, PostgreSQL 17, plan free, creado 2026-04-11) | ✅ token válido (org `org-gentle-term-14196999`) |
| Cloudinary | Subida de imágenes (`src/app/api/upload`) | ✅ (env vars presentes) |
| APK | Repo de releases `ReidelAlcantara/PalomaGest-APK` + auto-actualización vía `/api/release` | ✅ |
| CI/CD | GitHub Actions: `ci.yml`, `neon-backup.yml`, `notifications-cron.yml`; deploy por push a `main` | ✅ |
| Observabilidad | Sentry (DSN en producción) + Vercel Analytics | ✅ |

### 2.2 Arquitectura actual

- **Next.js 16.1.1** (App Router, React 19, Tailwind 4, shadcn/ui, framer-motion, Zustand 5).
- **SPA de una sola ruta** (`src/app/page.tsx`): navegación por estado (`Screen` union de 27 valores)
  en `src/store/app-store.ts`, renderizada por `AppShell.tsx` con `AnimatePresence`.
- **Backend**: 67 rutas API bajo `src/app/api/**`, guardián único `extractUserId()` (JWT Bearer o
  initData de Telegram). Prisma 7 + `@prisma/adapter-pg` contra Neon.
- **Motor offline** (v3.8–v4.1, muy maduro): Dexie (`palomagest-sync`), espejos de 5 entidades +
  2 pseudo-entidades, outbox FIFO con idempotencia `clientOpId` (`SyncOpLog`), pull delta por
  `updatedAt`, `syncMutate()` como único camino de mutación.
- **APK**: Capacitor 8 (`com.ada.palomagest.com`), build estático (`next.config.mobile.ts`,
  `MOBILE_BUILD=1`), JWT en localStorage, deep link `palomagest://auth`.
- **PWA**: `@ducanh2912/next-pwa`, `manifest.json` con 3 shortcuts, `offline.html`.
- **Crons Vercel** (`vercel.json`): notificaciones diarias 12:00 y snapshot estadístico mensual.

### 2.3 Módulos funcionales (9)

1. **Mi Palomar** — palomas, genealogía, perfil-documento, bajas (muerte/pérdida/venta) y recuperación.
2. **Reproducción** — máquina de estados `CROSS_REGISTERED→…→COMPLETED/FAILED`, registro de pichones.
3. **Tratamientos médicos** — vademécum pre-cargado, planes, calendario, duplicados prohibidos.
4. **Capturas** — registro 100 % offline, agrupación por palomo seductor.
5. **Competiciones / Rankings / Puntos** — módulo social multiusuario; puntos canjeables por licencia.
6. **Compra-Venta + Mercado común** — finanzas del palomar y marketplace multiusuario.
7. **Estadísticas** — Recharts + snapshots mensuales.
8. **Configuración** — perfil, listas configurables, import/export, panel de sync, changelog.
9. **Licencia** — trial/premium, activación por Stars / manual / gift.

### 2.4 Autenticación y sesiones hoy

| Método | Flujo | Dónde vive |
|---|---|---|
| Telegram initData | `POST /api/auth/telegram` valida firma (`@telegram-apps/init-data-node`), upsert por `telegramId`; cada request lleva `X-Telegram-Init-Data` | MiniApp de Telegram |
| Google GIS | `ux_mode redirect` → `POST /api/auth/google/callback` → JWT 30 días en `#palomagest-token=…` | Web, PWA, APK |
| Escritorio | `POST /api/auth/desktop/request-code` (código de 6 dígitos **enviado por el bot de Telegram**) → `verify-code` → JWT 30 días | **A ELIMINAR** |

JWT propio HMAC-SHA256 (`src/lib/auth.ts`, firmado con `LICENSE_SECRET_SEED`, `tokenVersion` para
revocación, 30 días). Persistencia en `localStorage` (`palomagest-web-token`).

Env vars de auth presentes en Vercel: `GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID`,
`ADMIN_EMAIL`, `ADMIN_TELEGRAM_ID`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`,
`LICENSE_SECRET_SEED`.

### 2.5 Monetización hoy

- **Trial**: 30 días desde `max(createdAt, 2026-04-14)` — `GET /api/license/status`.
- **Stars**: `POST /api/license/stars-payment` → `createInvoiceLink` (500 XTR ≈ 6.50 USD, 1 año) →
  webhook `/api/webhooks/telegram` (`successful_payment`, idempotencia por
  `telegram_payment_charge_id` en `License.notes`) → `activateLicense()` +365 días.
- **Manual**: `LicenseRequest` PENDING → admin aprueba (bot `/activar` o `POST /api/license/approve`).
- **Gift**: clave `XXXX-XXXX-XXXX-XXXX` vinculada a huella de dispositivo.
- **Gating**: a nivel de app completa (`AppShell` fuerza pantalla `licencia` si `!isPremium`).

### 2.6 Hallazgos clave del mapeo

**Fortalezas** (la migración es viable con cirugía, no reescritura):
1. La SPA es agnóstica del canal: `detectPlatform()` (`src/lib/platform.ts`) ya centraliza el
   multiplexado telegram/web/browser, y el motor offline no toca auth.
2. El patrón "factura → pago → webhook firmado → activar licencia +1 año con idempotencia" ya
   existe para Stars: se replica casi 1:1 con QvaPay.
3. El trial de 30 días ya está implementado y persistido.
4. Google login ya funciona en web+APK con redirect (v4.2.0) — se conserva tal cual.
5. La ausencia de README y de un plan escrito (este documento) era la mayor deuda de
   documentación; se corrige en este mismo commit.

**Deudas/riesgos detectados**:
1. `User.telegramId` es requerido y único — TODAS las cuentas (incluidas las de Google) llevan un
   telegramId (sintético en las de Google). Migración obligatoria antes del auth QvaPay.
2. Notificaciones push y códigos de login dependen del **Bot de Telegram**: el bot SE CONSERVA
   (decisión 2026-11-09 de mantener la mini-app de Telegram); los códigos de login de escritorio
   sí se retiran en F6 (queda `NotificationDrawer` + badge como hoy).
3. La navegación SPA **no usa `history`** (Zustand): el botón atrás automático de QvaPay no
   funcionará sin intervención → hay que tomar control con `QvaPay.ui.backButton` (§4.2 SDK).
4. CSP actual solo permite `frame-ancestors` de telegram.org → añadir `www.qvapay.com` (contenedor
   de la mini-app y simulador).
5. `img-src` no incluye QvaPay → los avatares de usuarios QvaPay (`user.avatar`) no cargarían.
6. Repo privado con nombre heredado (`…-Web-Telegram-Escritorio`) que quedará desactualizado →
   propuesta de rename en §11 (opcional, decisión del orquestador).

---

## 3. Aclaración de plataforma: QvaPay y qUSD

**Nota terminológica importante.** En los requisitos se menciona "el mercado de miniapps de
cubapay" y "qUSD en cubapay". Tras la investigación (2026-11-08):

- La plataforma que **sí** opera un marketplace de mini-apps, usa **qUSD** como saldo estable
  (1 qUSD = 1 USD), exige KYC y publica directrices de revisión es **QvaPay**
  (`qvapay.com`, app móvil en Google Play/TestFlight, API `api.qvapay.com`).
- Existe además un servicio "CubaPay" (`cubapay-api.com`): pasarela de cobros por Transfermóvil
  con confirmación automática (órdenes en CUP, webhooks firmados). **No tiene marketplace de
  mini-apps ni qUSD**; es un producto distinto y complementario (cobro en CUP nacional).

**Interpretación adoptada en este plan**: el objetivo es el **marketplace de mini-apps de la app
móvil de QvaPay**, con precio Pro de **1 qUSD/año** dentro de QvaPay. Si el orquestador quisiera
además cobrar en CUP por Transfermóvil (canal CubaPay) como método manual, el sistema de
`LicenseRequest` manual ya lo soporta y se detalla en §8.4. **Pendiente de confirmación** (§11-D1).

El marketplace funciona así (fuente: docs oficiales, Apéndice B):
- Las mini-apps **solo se usan dentro de las apps móviles de QvaPay** (Android/iOS), a pantalla
  completa; cada publicada tiene página pública `https://www.qvapay.com/apps/<slug>`.
- El usuario entra **con su cuenta de QvaPay** (sin registros nuevos) y paga **con su saldo qUSD**.
- Requiere cuenta QvaPay con **KYC aprobado** tanto para el desarrollador como para los usuarios
  (login y pagos rechazan con `NOT_ALLOWED` sin KYC).

---

## 4. Directrices oficiales de QvaPay mini-apps (recopilación completa)

Recopilación íntegra de la documentación oficial de mini-apps (7 secciones) que la plataforma
exige cumplir. Cada requisito se mapea a la fase del plan que lo cubre.

### 4.1 Requisitos previos (cuenta y App)

| Requisito | Detalle | Fase |
|---|---|---|
| Cuenta QvaPay con KYC aprobado y sin restricciones | Necesario para publicar y para que los usuarios entren/paguen | F0 |
| App creada en el panel de desarrollador (`Mis Aplicaciones`) | Entrega `app-id` (UUID) + `app-secret` (se muestra una sola vez) | F0 |
| Dominio propio con HTTPS para la web | ✅ ya cumplido: `https://gestiondepalomares.cu` | — |
| App con **callback https** para el webhook de pago | Endpoint público en Vercel | F1 |
| Mini-app con slug, nombre y URL de entrada | Configuración de la ficha | F0/F8 |

### 4.2 Identidad del usuario (auth de la mini-app)

- SDK: `QvaPay.auth.requestLogin({ scopes })` → `{ init_data, hash, scopes }`; sin scopes pide
  `['profile']`.
- Scopes: `profile` (username, name, lastname, avatar) y `kyc` (kyc, gold). **Nunca** se comparten
  email, teléfono ni saldo. Solo se pueden pedir los scopes marcados en la ficha.
- `init_data` es una query string firmada: campos `auth_date, nonce, app_uuid, mini_app, scopes,
  user, hash`.
- **Verificación en servidor** (obligatoria): `data_check_string` = campos ordenados alfabéticamente
  `clave=valor` unidos por `\n`; `secret_key = HMAC_SHA256("QvaPayMiniApp", app-secret)`;
  `hash = hex(HMAC_SHA256(secret_key, data_check_string))` comparado en tiempo constante;
  rechazar `auth_date` viejos y `app_uuid` ajeno; guardar `nonce` para impedir reusos.
- Tras verificar: **crear sesión propia** (nuestro JWT) — no re-pedir `requestLogin` en cada
  petición. El usuario puede revocar el acceso desde la app.
- KYC obligatorio para el usuario; si no lo tiene, la app le enseña cómo verificarse y el login
  rechaza con `NOT_ALLOWED`.

### 4.3 Cobros

- Flujo: (1) servidor crea factura `POST https://api.qvapay.com/v2/create_invoice` con headers
  `app-id`/`app-secret` y body `{ amount, description, remote_id, webhook?, expire_at? }` →
  guarda `transaction_uuid`; (2) frontend `QvaPay.payments.payInvoice(uuid)`; (3) usuario confirma
  con PIN; (4) **webhook firmado** → solo entonces se entrega el producto.
- Webhook: `POST` con body `{ transaction_uuid, remote_id, status, amount, signed, created_at,
  updated_at }` y cabeceras `x-qvapay-signature: sha256=<hex>` (HMAC-SHA256 del **cuerpo crudo**
  con `app-secret`) + `x-qvapay-timestamp`. Verificar firma en tiempo constante; responder `2xx`
  rápido; **idempotente** (el mismo pago puede llegar varias veces; clave `transaction_uuid`);
  reintentos de QvaPay a los 5 y 30 s.
- Reglas: factura de la **misma App** que la mini-app (`INVOICE_APP_MISMATCH` si no), pendiente y
  no caducada, saldo suficiente, el pagador no puede ser la propia cuenta; **máximo por pago y
  máximo por usuario en 24 h** (diseñar importes por debajo); controles de cumplimiento por pago
  (sanciones, Travel Rule, certificación OFAC del pagador si quien cobra es nacional cubano);
  idempotencia nativa anti doble toque.
- **Nunca** confiar en el frontend para entregar el producto.

### 4.4 SDK y UI (integración con la app anfitriona)

- `window.QvaPay` lo inyecta la app **solo en los orígenes de la lista "Orígenes permitidos"**;
  fuera de la app no existe. Simulador: `<script src="https://www.qvapay.com/miniapps/sdk-sim.js">`
  + evento `qvapay:ready`.
- **Barra superior siempre de QvaPay**: no pintar otra barra propia debajo. Personalizar con
  `QvaPay.ui.header.set({ subtitle, actions })` (subtítulo ≤ 48 chars; hasta 2 acciones con icono
  del catálogo y `label` obligatorio; evento `headerAction`).
- Colores: `QvaPay.ui.colors.set({ header, background })` — solo hex opaco `#RRGGBB`.
- Tema: `getTheme()` → `{ mode, colors }` + evento `themeChanged`; pintar la mini-app con los
  colores de la app.
- Botón principal: `ui.mainButton.set({ text, visible, loading, enabled })` (texto ≤ 32 chars) +
  evento `mainButton`.
- **Botón atrás**: automático con historial del navegador; **si la navegación no pasa por el
  historial (SPA por estado, nuestro caso), tomar control con `ui.backButton.set({ visible: true })`
  y el evento `backButton`**.
- Vibración/toast: `ui.haptic('light'|'medium'|'heavy'|'success'|'warning'|'error')`,
  `ui.toast(msg, { type })` (≤ 120 chars, sale con el nombre de la mini-app).
- Enlaces: `openLink(url)` solo `https` (≤ 2048); nunca `window.open`/`target="_blank"`; no
  iframes de otros orígenes (iOS los bloquea fuera de Orígenes permitidos); sin autoplay con sonido.
- Compartir: `QvaPay.share({ text })` con la página pública `qvapay.com/apps/<slug>`.
- Ciclo de vida: `ready()` para quitar el loader nativo; `close()`; `launchParams.language`
  (`es`, `en`, `pt-BR`).
- Errores por `code`: `USER_CANCELLED`, `NOT_ALLOWED`, `INVALID_PARAMS`, `UNKNOWN_METHOD`, `BUSY`,
  `NETWORK`, `INVOICE_APP_MISMATCH`, `FAILED`. El `message` llega en el idioma del usuario.
- Contenedor: solo HTTPS; sin cookies de terceros; la sesión QvaPay nunca entra al WebView.

### 4.5 Pruebas (sin dinero real)

1. **Simulador** (panel de desarrollador, pestaña Mini-app): iframe con móvil de prueba; requiere
   `Content-Security-Policy: frame-ancestors 'self' https://www.qvapay.com` (o quitar
   `X-Frame-Options`); login real firmado con tu `app-secret` (el usuario eres tú); solo facturas
   de prueba; `ui.*` completo; "URL de prueba" para iterar en local sin desplegar.
2. **Modo prueba** de la App: toda factura de `/v2/create_invoice` se da por pagada al crearse y
   llega el webhook — ideal para probar el backend sin dinero.
3. **Vista previa en móvil**: con la mini-app en Borrador/En revisión aparece en el catálogo solo
   para la cuenta dueña; login real; **los cobros son reales** (no puedes pagarte a ti mismo).

### 4.6 Publicación y directrices de contenido

- **Estados**: Borrador → En revisión → Publicada (también Suspendida). Publicada no es editable:
  los cambios se piden por la pestaña **Conversación** del panel.
- **Requisitos de publicación**: KYC aprobado; App activa; slug + nombre + URL de entrada; icono
  cuadrado ≥ 256 px; descripción corta; callback https del webhook.
- **Portada** (opcional, recomendada): horizontal 16:9 ≥ 1280×720, JPG/PNG/WebP (no SVG), velo
  oscuro inferior, sin texto en la imagen; **necesaria para optar a destacada**.
- **Directrices de calidad**: funcionar en móvil real (carga, login y cobro de prueba); pedir solo
  los datos necesarios y explicar para qué; usar la barra superior de QvaPay sin duplicarla;
  confirmar pagos por webhook; cumplir los Términos de QvaPay; nada de juegos de azar con dinero,
  rifas ni loterías pagadas; no hacerse pasar por QvaPay (sus dominios no valen como origen).
- **Slug permanente** tras publicar. **Featured** lo decide QvaPay (con portada es requisito).
- Suspensión: incumplimiento o riesgo para usuarios; el anuncio se retira del canal de Telegram.
- Revisión con usuario especial `revision_qvapay` (uuid aleatorio sin cuenta); en revisión solo se
  pagan facturas de prueba.

### 4.7 Checklist de cumplimiento (resumen ejecutable)

| # | Requisito | Cómo lo cumple PalomaGest | Fase |
|---|---|---|---|
| 1 | HTTPS + dominio propio | `gestiondepalomares.cu` (Vercel) | ✅ |
| 2 | Orígenes permitidos = dominio propio | Configurar `https://gestiondepalomares.cu` en la ficha | F0 |
| 3 | Login solo con QvaPay en la mini-app | `requestLogin` + verificación server + JWT propio | F3 |
| 4 | Pedir solo scopes necesarios | `profile` (username/name/lastname/avatar) | F3 |
| 5 | Sin barra propia bajo la de QvaPay | Ocultar `Header.tsx` cuando `window.QvaPay.ui.header` existe | F2 |
| 6 | Botón atrás funcional en SPA sin historial | `backButton.set` + evento → `appStore.goBack()` | F2 |
| 7 | Tema claro/oscuro de la app anfitriona | `getTheme()` → `ThemeProvider` + `themeChanged` | F2 |
| 8 | Pagos por webhook firmado, no frontend | `/api/webhooks/qvapay` (HMAC raw body) | F4 |
| 9 | Idempotencia de pagos | `License.notes` = `qvapay_charge:<transaction_uuid>` | F4 |
| 10 | Icono ≥ 256 px + descripción corta | `resources/icon.png` (1024) + tagline | F8 |
| 11 | Portada 16:9 ≥ 1280×720 | Diseñar cover (opta a featured) | F8 |
| 12 | Webhook https accesible | `https://gestiondepalomares.cu/api/webhooks/qvapay` | F1 |
| 13 | Funciona en móvil real | Vista previa + APK (mismo build) | F7 |
| 14 | KYC del desarrollador | Paso manual del orquestador | F0 |

---

## 5. Arquitectura objetivo

### 5.1 Canales y matriz de auth/pago

| Canal | Distribución | Métodos de login | Método de pago Pro |
|---|---|---|---|
| **Mini-app QvaPay** | Catálogo de mini-apps de la app QvaPay (Android/iOS) | **Solo QvaPay** (`requestLogin`) — ningún otro método, como exige la plataforma | `create_invoice` + `payInvoice` (1 qUSD) |
| **Web** | `gestiondepalomares.cu` (PWA) | **QvaPay (vinculación por código)** + **Google** | Factura QvaPay con URL compartible (paga en qvapay.com o app) |
| **APK Android** | GitHub Releases (auto-update) | **QvaPay (vinculación por código)** + **Google** | Ídem web |
| **Mini-app Telegram** | Bot de Telegram (`t.me/…` enlace a la MiniApp) | **Telegram (initData) o QvaPay (vinculación por código)** — el usuario elige | Telegram Stars (nativo) + factura QvaPay con URL compartible |
| ~~Escritorio~~ | — | **ELIMINADO** (request-code/verify-code por bot) | — |

### 5.2 Flujos nuevos

**A) Login en la mini-app (canal QvaPay)**:
```
SplashScreen detecta window.QvaPay → plataforma 'qvapay'
  → QvaPay.ready() tras pintar
  → si no hay JWT local: QvaPay.auth.requestLogin({scopes:['profile']})
  → POST /api/auth/qvapay  { init_data }            (una sola vez)
     servidor: verifica firma HMAC + app_uuid + frescura + nonce
               → upsert User por qvaPayUuid → emite JWT 30 días
  → de aquí en adelante: Authorization: Bearer <JWT> (idéntico a Google)
```

**B) Pago Pro (mini-app)**:
```
LicenciaScreen → POST /api/license/qvapay-payment
   servidor: create_invoice { amount: 1.00, description: 'PalomaGest Pro — 1 año',
               remote_id: userId, webhook: .../api/webhooks/qvapay, expire_at: +24h }
   → { transaction_uuid, invoice_url }
→ QvaPay.payments.payInvoice(transaction_uuid)
→ webhook POST /api/webhooks/qvapay (firma verificada, idempotente)
   → si status=paid && amount=1.00 && charge no visto → activateLicense(userId, +365d)
→ la app refresca /api/license/status (polling ligero tras 'paid' + aviso)
```

**C) Login QvaPay en web/APK/mini-app de Telegram (patrón de vinculación por código, sin contraseñas)**:
```
WebLoginScreen (web/APK) o pantalla de elección (mini-app Telegram): botón "Entrar con QvaPay"
 → POST /api/auth/qvapay-link/start → { code: 'ABC123' } (10 min de vida)
 → la web muestra el código y hace polling GET /api/auth/qvapay-link/status?code=…
Usuario (en su móvil): abre PalomaGest como mini-app en QvaPay → Configuración
 → "Vincular sesión web" → introduce ABC123
   → POST /api/auth/qvapay-link/confirm (JWT del mini-app) marca el código como consumido
La web recibe en el siguiente polling un JWT de 30 días → sesión iniciada
```
*Fundamento*: la única identidad QvaPay verificable fuera del contenedor es la que ya tiene sesión
legítima en la mini-app; el patrón de código (tipo WhatsApp Web / Netflix) evita pedir credenciales
QvaPay a terceros (prohibido conceptualmente y riesgoso). Alternativa simplificada en §11-D3.

### 5.3 Retirada y permanencia: escritorio fuera, Telegram se queda

> **Decisión del orquestador (2026-11-09)**: la mini-app de Telegram SE MANTIENE como canal de
> primera clase. No hay ventana de migración ni eliminación en v5.1. QvaPay se añade como segunda
> identidad disponible en ese canal, no como reemplazo.

- **Escritorio (v5.0, F6)**: eliminar `request-code`/`verify-code` + UI de código (acceso
  "Telegram ID + código" de `WebLoginScreen`). Conservar `/api/auth/desktop/session`
  (revalidación de JWT usada por web/APK) renombrado conceptualmente a "sesión web". Las sesiones
  JWT emitidas siguen válidas.
- **Telegram (permanente)**:
  - Login por elección del usuario: "Continuar con Telegram" (initData, que pasa de automático a
    tap explícito) o "Entrar con QvaPay" (mismo patrón de código de §5.2-C, canjeado desde la
    mini-app de QvaPay). Preferencia recordada para no preguntar en cada apertura.
  - `TelegramProvider`, script `telegram-web-app.js`, rutas `/api/auth/telegram` y
    `webhooks/telegram`, `stars-payment`, CSP de telegram.org y el bot **se conservan tal cual**.
  - **Stars sigue siendo el pago nativo** del canal (las licencias STARS se siguen emitiendo);
    la factura QvaPay con URL se ofrece como alternativa en `LicenciaScreen`.
  - Notificaciones del bot y `User.telegramId`: sin cambios.

---

## 6. Cambios en el modelo de datos (Prisma)

Migración `2026xxxx_qvapay_auth` (una sola, con `prisma migrate dev` sobre rama de feature):

```prisma
model User {
  // ── ANTES ── telegramId String @unique        (requerido)
  telegramId    String?   @unique    // nullable: herencia de cuentas Telegram
  qvaPayUuid    String?   @unique    // identidad QvaPay (estable, del scope profile)
  qvaPayUsername String?             // @username de QvaPay (mostrarlo en la UI)
  // resto sin cambios …
}

enum LicenseType {
  STARS      // heredado (licencias ya emitidas)
  QVAPAY     // nuevo: pagos por factura QvaPay
  MANUAL
  GIFT
}

model QvaPayLinkCode {                 // patrón de vinculación web (flujo C)
  id         String   @id @default(cuid())
  code       String   @unique          // 6 caracteres A-Z2-9 (sin ambiguos)
  createdAt  DateTime @default(now())
  expiresAt  DateTime                 // +10 minutos
  consumedAt DateTime?                // canje atómico anti-replay
  @@index([code])
}
```

Notas:
- `EmailAccount` (Google) ya existe y no cambia.
- `License.notes` mantiene el patrón de idempotencia: `qvapay_charge:<transaction_uuid>`.
- `ADMIN_TELEGRAM_ID` deja de usarse; el admin pasa a `ADMIN_EMAIL` (ya presente en env) o
  `ADMIN_QVAPAY_UUID` (nueva env).
- Las 67 rutas API no cambian de contrato: siguen recibiendo JWT Bearer (la fuente del JWT es lo
  nuevo). La rama initData de `extractUserId()` se conserva (Telegram sigue siendo canal activo).

---

## 7. Fases de implementación

> Convenciones: cada fase = 1 PR a `main` con conventional commits en español (estilo histórico del
> repo). Criterios de aceptación verificables antes de mergear. Sin romper producción en ninguna
> fase (feature flags por plataforma cuando haga falta).

### Fase 0 — Preparación en el panel de QvaPay (manual, orquestador)

> **✅ F0 COMPLETADA el 2026-11-08 (sesión 3) — toda por API, sin panel manual.**
> Detalle completo en `docs/ESTADO-DESARROLLO.md` §4. Resumen: login 2FA resuelto (el código
> de 4 dígitos llega AL EMAIL como `two_factor_code` del `POST /auth/login`); KYC ya aprobado;
> App creada (UUID `24f1e44a-1eda-4df4-8440-5d8cb23d62f5`); mini-app configurada por
> `PUT /app/{uuid}/miniapp` (slug `palomagest`, draft, checklist 6/6); Modo prueba ACTIVADO;
> secretos en Vercel (production+preview); `create_invoice` sandbox verificado. **NO enviada a
> revisión** (regla del orquestador). Criterio de salida (0.6 simulador) queda para validar en
> persona con la vista previa móvil; CSP verificada en vivo.

| # | Tarea | Detalle |
|---|---|---|
| 0.1 | Cuenta QvaPay con KYC | Verificación de identidad aprobada y sin restricciones |
| 0.2 | Crear la App | Panel → *Mis Aplicaciones* → nueva app. Guardar `app-id` (UUID) y `app-secret` (se muestra UNA sola vez) en un gestor seguro |
| 0.3 | Configurar la mini-app | Sección *Mini-app* → slug propuesto: `palomagest`; nombre `PalomaGest`; tagline (≤ descripción corta): p. ej. "Gestión integral de palomares: cría, salud, capturas y finanzas"; URL de entrada `https://gestiondepalomares.cu/?src=qvapay`; Orígenes permitidos: `https://gestiondepalomares.cu`; scopes: `profile` |
| 0.4 | Callback del webhook | `https://gestiondepalomares.cu/api/webhooks/qvapay` (se crea en F1; se puede dejar configurado antes) |
| 0.5 | Guardar secretos en Vercel | `QVAPAY_APP_ID`, `QVAPAY_APP_SECRET`, `QVAPAY_APP_UUID`, `QVAPAY_MINIAPP_SLUG` (production+preview) |
| 0.6 | Probar el simulador | Abrir el simulador con la URL de producción (aunque la app aún no detecte QvaPay, debe cargar) |

**Criterio de salida**: simulador carga `gestiondepalomares.cu` sin blank screen (requiere F1-CSP
para el iframe; se valida junto a F1).

### Fase 1 — Núcleo QvaPay en el servidor (lib + webhook + CSP)

- **`src/lib/qvapay.ts`** (nuevo):
  - `verifyQvaPayInitData(initData, { appSecret, appUuid, maxAgeSeconds })` — implementación
    exacta de la doc oficial (sort alfabético, `\n`, `secret_key = HMAC_SHA256("QvaPayMiniApp",
    app-secret)`, `timingSafeEqual`, chequeo `app_uuid`, ventana `auth_date`, registro de `nonce`).
  - `createQvaPayInvoice({ amount, description, remoteId, expiresInH })` → `POST
    https://api.qvapay.com/v2/create_invoice` con headers `app-id`/`app-secret`; devuelve
    `{ transaction_uuid, invoice_url }`.
  - `isValidQvaPayWebhook(rawBody, signatureHeader, appSecret, timestampHeader)` — HMAC-SHA256 del
    cuerpo crudo + ventana de timestamp (anti-replay).
  - Rate limits propios con `checkRateLimit` (pagos: 5/15 min por usuario, como Stars).
- **`src/app/api/webhooks/qvapay/route.ts`** (nuevo): espejo del webhook de Telegram —
  firma + idempotencia (`qvapay_charge:<uuid>` en `License.notes`) + validación de importe
  (== 1.00) y estado `paid` → `activateLicense(remote_id, +365 días)` + marcar `LicenseRequest`
  pendientes como APPROVED. Responder `2xx` inmediato. **Idempotente**.
- **`next.config.ts`**: CSP — `frame-ancestors 'self' https://www.qvapay.com https://web.telegram.org
  https://*.telegram.org` (Telegram se mantiene como canal, decisión 2026-11-09); `script-src` += `https://www.qvapay.com`
  (sdk-sim.js del simulador); `img-src` += `https://*.qvapay.com` (avatars).
- **`.env.example`**: sección QvaPay (ya incluida en este commit).
- Tests unitarios: firma init_data (vector de prueba construido con la misma rutina), webhook
  válido/inválido/repetido.

**Criterios de aceptación**: (1) `curl` con webhook simulado y firma correcta activa licencia en BD
local; firma incorrecta → 401; repetido → 200 sin doble activación. (2) Modo prueba de la App
creando facturas → webhook llega y activa. (3) Simulador carga la web sin blank.

### Fase 2 — Contorno de plataforma `qvapay` (frontend)

> **✅ F2 COMPLETADA el 2026-11-08 (sesión 4).** Detalle en `docs/ESTADO-DESARROLLO.md` §4-ter.
> Resumen: plataforma `qvapay` en detectPlatform · `src/lib/qvapay-client.ts` (tipos del puente,
> subtítulos, regla atrás, espera `qvapay:ready`) · `QvaPayProvider` (ready, tema en caliente,
> color #01084E, header con subtitle+2 acciones, botón atrás dinámico, idioma, logout→close) ·
> `sdk-sim.js` beforeInteractive + anti-flash · CSS `.in-qvapay` (sin doble barra, safe-areas) ·
> hápticos nativos vía puente · sesión JWT restaurable como web · landing saltado en la mini-app.
> Verificación: tsc ✅ · vitest 234/234 (20 nuevos) ✅ · eslint ✅ · next build ✅.
> Pendiente en persona: simulador del panel + vista previa móvil (criterios de salida abajo).

- **`src/lib/platform.ts`**: `detectPlatform()` añade `'qvapay'` (orden: Capacitor →
  `window.QvaPay` → telegram → web/browser). `drawerNavigationEnabled()` incluye `qvapay`
  (la mini-app es móvil puro: drawer + bottom nav acoplada, como APK/Telegram hoy).
- **`src/components/providers/QvaPayProvider.tsx`** (nuevo, monta en `layout.tsx`):
  - Espera del puente (`window.QvaPay` o evento `qvapay:ready`).
  - `QvaPay.ready()` al terminar el splash.
  - Tema: `getTheme()` → sincronizar `next-themes` (`dark`/`light`) + `on('themeChanged')`.
  - Header: si `window.QvaPay.ui.header` → clase `in-qvapay` en `<html>` (CSS oculta `Header.tsx`)
    y `header.set({ subtitle })` por pantalla (p. ej. "PalomaGest · Mi Palomar"); hasta 2 acciones
    (buscar → CommandPalette, campana → NotificationDrawer) con `on('headerAction')`.
  - **Botón atrás**: `ui.backButton.set({ visible: true })` + `on('backButton')` →
    `useAppStore.getState().goBack()` (la SPA no usa history; sin esto el usuario queda encerrado).
  - Colores de marca: `ui.colors.set({ header: '#01084E' })` (azul institucional de PalomaGest).
  - Haptics/toast: mapear éxitos de guardado (`syncMutate` ok → `haptic('success')`).
  - `launchParams.language`: si viene `en`/`pt-BR`, mostrar aviso de que la app está en español
    (v1) — sentar la base para i18n futuro.
- **`globals.css`**: reglas `.in-qvapay` (ocultar Header propio, respetar safe-areas).
- **`LandingScreen`** dentro de la mini-app: saltarla (el usuario ya viene de QvaPay) → ir directo
  a login/onboarding; `share()` disponible en Configuración ("Compartir PalomaGest").
- Splash: `ready()` + `QvaPay.close()` en "Cerrar sesión" (vuelve al catálogo).

**Criterios**: en el simulador — sin doble barra superior, atrás funciona en toda la navegación,
tema cambia en caliente, sin console errors del puente; Lighthouse móvil sin regresiones.

### Fase 3 — Autenticación QvaPay (mini-app)

> **✅ F3 COMPLETADA el 2026-11-08 (sesión 5).** Resumen: ruta `POST /api/auth/qvapay`
> (sondeo `unlinked` vs `create:true` — dos pasos para preguntar antes de crear cuenta) ·
> `verifyQvaPayInitData` con `registerNonce:false` en el sondeo (el mismo init_data sirve
> para la confirmación) · `resolveQvaPayAccount` (login + refresco de @handle, creación con
> `telegramId:null`, race-safety por unique) · `QvaPayLoginCard` (un solo botón "Continuar
> con QvaPay", panel "cuenta nueva" con ruta honesta para usuarios Google/Telegram — sin
> merge por semejanza) · AccountScreen y WebLoginScreen ofrecen SOLO QvaPay en la
> mini-app (directriz) · rate limit 10/15 min por IP · JWT 30 d revocable idéntico al de
> Google. Verificación: tsc ✅ · vitest 252/252 (18 nuevos) ✅ · eslint ✅ · next build ✅.
> Pendiente en persona: login end-to-end en simulador/vista previa móvil (criterios abajo).

- **`POST /api/auth/qvapay`** (nuevo): recibe `{ initData }` → `verifyQvaPayInitData` → upsert
  `User` por `qvaPayUuid` (crear con username = `user.username` de QvaPay, avatar opcional) →
  emitir JWT 30 días (mismo `createJWT` de Google) → devolver `{ token, user }`.
- **`AccountScreen`** (registro): en plataforma `qvapay`, un solo botón "Continuar con QvaPay"
  (`requestLogin({scopes:['profile']})`); sin formulario, sin Google, sin nada más (directriz:
  "sin formularios ni contraseñas"). Manejo de errores por `code`: `USER_CANCELLED` (nada),
  `NOT_ALLOWED` (la app ya explicó el KYC), `NETWORK` (reintentar).
- **`apiFetch`**: en `qvapay`, usar Bearer como en web (sin headers de Telegram).
- **Vinculación de cuentas**: si un usuario Google/Telegram entra por la mini-app con un
  `qvaPayUuid` nuevo → pantalla "¿Vincular esta cuenta de QvaPay a tu perfil?" (merge seguro,
  sin duplicar palomares). Si el `qvaPayUuid` ya existe → sesión directa.
- Migración Prisma de §6 desplegada **antes** de mergear esta fase (`prisma migrate deploy` en
  `vercel-build` ya lo aplica).

**Criterios**: login end-to-end en simulador (usuario real del dueño) y en vista previa en móvil;
JWT persiste 30 días; revocación (`revoke-tokens`) funciona igual.

### Fase 4 — Monetización QvaPay (Pro 1 qUSD/año)

- **`POST /api/license/qvapay-payment`** (nuevo): autenticado + rate limit →
  `createQvaPayInvoice({ amount: 1.00, description: 'PalomaGest Pro — 1 año',
  remoteId: userId, expiresInH: 24 })` → `{ transaction_uuid, invoice_url }`.
- **`LicenciaScreen`**:
  - Mini-app: "Pagar 1 qUSD (≈ 1 USD) al año" → `payInvoice(uuid)` → al resolver `paid`:
    `haptic('success')` + toast + polling de `/api/license/status` (el webhook es el que manda;
    la UI solo refleja). `BUSY`/`USER_CANCELLED`/`FAILED` con mensajes en español.
  - Web/APK: mismo endpoint → abrir `invoice_url` en pestaña nueva (`window.open` aquí sí vale,
    no estamos en el contenedor) o QR del enlace; al volver a la app, refrescar estado.
  - `expire_at` corto y aviso "el enlace caduca en 24 h".
  - Estados visuales: trial activo (días restantes), trial expirado, Pro activo (fecha de
    renovación), error de pago (reintentar).
- **Stars SE MANTIENE** como pago nativo de la mini-app de Telegram (decisión 2026-11-09, §5.3);
  la factura QvaPay se ofrece allí como alternativa (URL compartible, mismo endpoint).
- Los métodos **manual** (comprobante en `LicenseRequest.notes`, aprobación admin) y **gift**
  se conservan tal cual — son la red de seguridad para quien no tenga saldo QvaPay.
- `activateLicense()` se reutiliza idéntica (hereda extensión desde `expiresAt` si aún no vence).

**Criterios**: pago de prueba completo en Modo prueba (webhook → licencia +365 d visible);
idempotencia verificada (reenvío del mismo webhook no duplica); factura de otra App rechazada.

### Fase 5 — QvaPay en web y APK (vinculación por código)

- Rutas nuevas: `POST /api/auth/qvapay-link/start` (código 6 chars, 10 min, rate limit),
  `GET /api/auth/qvapay-link/status?code=` (polling ligero; devuelve `{status}` o
  `{status:'linked', token, user}` UNA vez), `POST /api/auth/qvapay-link/confirm` (JWT requerido;
  canje atómico del código).
- **`WebLoginScreen`**: botones "Continuar con Google" (existente) + "Entrar con QvaPay" (muestra
  código + instrucciones "Ábrela en la app de QvaPay → Configuración → Vincular sesión web").
- **`ConfiguracionScreen`**: sección "Vincular sesión web" (visible solo en plataforma `qvapay`)
  con input del código.
- APK: mismo flujo (el WebView abre el origin público; el código evita depender de deep links).
- UX: temporizador visual, reenvío de código, cancelación.

**Criterios**: web logueada por código desde el móvil en <1 min; código expirado/consumido
rechazado; el polling no dispara rate limit global (300/60 s).

### Fase 6 — Limpieza: escritorio fuera + QvaPay como segunda identidad en Telegram

> **Redefinida por el orquestador el 2026-11-09 (plan v1.1)**: Telegram NO se elimina (no existe
> la retirada v5.1). Quedan dos frentes: quitar el acceso de escritorio y añadir la elección de
> identidad en la mini-app de Telegram.

- **Escritorio fuera (v5.0)**:
  - Eliminar rutas `auth/desktop/request-code` y `auth/desktop/verify-code` (y los comandos de
    bot asociados a esos códigos). Conservar `auth/desktop/session` — revalidación de JWT usada
    por web/APK — conceptualmente "sesión web".
  - `WebLoginScreen`: quitar el acceso "Telegram ID + código de 6 dígitos" (quedan Google +
    QvaPay, como exige la matriz §5.1).
  - Aviso a APKs antiguas vía `/api/release` (R12): el auto-update ya empuja la nueva.
- **Mini-app de Telegram: elección de identidad (nuevo)**:
  - Pantalla de elección en plataforma `telegram`: «Continuar con Telegram» (initData existente;
    el auto-login pasa a requerir este tap explícito) y «Entrar con QvaPay».
  - «Entrar con QvaPay» reutiliza TAL CUAL el flujo de código de F5 (`qvapay-link/start` →
    polling de `qvapay-link/status` → canje desde la mini-app de QvaPay en Configuración →
    «Vincular sesión»). **Cero rutas de backend nuevas.**
  - Recordar la elección (localStorage) para no preguntar en cada apertura; «Cerrar sesión»
    vuelve a la pantalla de elección.
  - `AccountScreen`/`AuthProvider`: el login initData de Telegram pasa de automático a
    disparado por el botón (gate explícito); la sesión JWT QvaPay convive con la initData.
  - Actualizar textos de `QvaPayWebLinkCard` ("web, APK o la mini-app de Telegram").
- **Telegram se mantiene**: NO tocar `TelegramProvider`, script de `layout.tsx`, headers
  initData, `/api/auth/telegram`, `/api/webhooks/telegram`, `stars-payment`, `ADMIN_TELEGRAM_ID`,
  CSP telegram.org, `tg.openInvoice` ni el bot. Actualizar el comentario de `LicenciaScreen`
  ("F6 lo retirará…" ya no aplica: Stars sigue vigente en el canal).
- Documentar en `CHANGELOG.md` el breaking change (solo escritorio) y la nueva opción de login
  con QvaPay en la mini-app de Telegram.

**Criterios**: `rg -i "request-code|verify-code" src/` sin resultados; login Telegram end-to-end
funciona (initData tras tap explícito); «Entrar con QvaPay» desde la mini-app de Telegram completa
el vínculo por código en <1 min (mismo criterio que F5); Stars sigue operativa en `LicenciaScreen`
(canal Telegram); e2e smoke verde; APK antigua con Google login sigue funcionando (no romper
sesiones JWT existentes).

### Fase 7 — Pruebas integrales

- Unit (Vitest): `verifyQvaPayInitData`, `isValidQvaPayWebhook`, licencia QVAPAY, link-codes.
- E2E (Playwright): login Google web; flujo de código QvaPay (mock de la confirmación);
  trial expirado → pantalla licencia; pago simulado (Modo prueba) → Pro activo.
- Simulador: pase completo de las directrices de calidad (§4.6) con checklist firmado.
- Vista previa en móvil real (Android): carga, login real, cobro **de prueba** únicamente.
- Regresión offline: sync Dexie intacto en las tres plataformas.
- Auditoría de seguridad: secretos solo en servidor (`app-secret` jamás en cliente), firmas en
  tiempo constante, rate limits, idempotencia.

### Fase 8 — Ficha de publicación y envío a revisión

- **Icono**: cuadrado ≥ 256 px (usar `resources/icon.png` 1024, exportado a los tamaños de la ficha).
- **Portada** 16:9 ≥ 1280×720 (JPG/PNG/WebP): foto de palomar/paloma mensajera en la mitad
  superior, velo oscuro inferior, sin texto — opta a *featured*.
- **Descripción corta/tagline** (es): "Gestiona tu palomar: palomas, cría, salud, capturas y
  finanzas. Prueba gratis 30 días."
- Categoría sugerida: *productivity/utility* (según catálogo disponible en la ficha).
- Enviar a revisión desde el panel; responder en la pestaña **Conversación** lo que pidan.
- Preparar anuncio para el canal de Telegram de QvaPay (la portada puede usarse de imagen).

### Fase 9 — Post-lanzamiento

- Monitorizar: pagos (webhook + panel QvaPay), conversión trial→Pro, errores Sentry, latencia.
- Soporte: responder Conversación cuando QvaPay lo solicite (obligación del desarrollador).
- Iteración: featured (si QvaPay destaca), i18n (`launchParams.language`), `mainButton` en pantallas
  clave, `share()` en logros (competiciones), QvaPay GOLD (`scope kyc`) para descuentos futuros,
  vinculación cruzada opcional de identidades (Google/QvaPay) desde Configuración.
- Contabilidad: registrar cada cobro (transaction_uuid, fecha, importe) para el cierre fiscal.

---

## 8. Monetización y precios

### 8.1 Estructura de planes

| Plan | Precio | Duración | Qué incluye |
|---|---|---|---|
| **Free (trial)** | 0 | 30 días desde el alta | Todo el producto (gating actual a nivel app) |
| **Pro** | **1 qUSD = 1 USD** | 365 días | Todo el producto, sin interrupciones |
| Manual (excepcional) | Equivalente en CUP/otra moneda al cambio vigente | 365 días | Igual; requiere aprobación admin con comprobante |
| Gift | — | 365 días | Claves regaladas (promoción/colaboradores) |

### 8.2 Precio ancla y equivalencias (cambio vigente)

- **Ancla**: 1.00 USD → factura QvaPay `amount: 1.00` (qUSD 1:1 con USD por diseño de la
  plataforma).
- **CUP (pago manual)**: el mercado P2P de QvaPay mostraba el 7-nov-2026 ofertas de
  ~**1.110–1.152 CUP/USD** (fuente: página oficial de QvaPay, sección P2P). Política propuesta:
  fijar el equivalente CUP en el momento de cada `LicenseRequest` (p. ej. hoy ≈ **1.150 CUP**,
  con redondeo a 50 CUP para el cobro en efectivo/transferencia), anotándolo en `notes` junto al
  comprobante. Revisión semanal de la tasa.
- **Otras monedas**: aplicar el cambio cross vigente contra el USD en el momento de la solicitud
  manual (EUR, etc.), documentado igual en `notes`.
- **Google Play** (si algún día se publica ahí, ver §11-D4): el tier mínimo de suscripción anual
  (~0.99 USD) para no crear fricción frente a QvaPay.
- **Puntos canjeables**: se conserva el canje puntos→licencia (ya implementado) como vía gratuita
  de largo plazo para usuarios muy activos (competiciones/capturas).

### 8.3 Canales de cobro por plataforma

| Canal | Mecanismo | Verificación |
|---|---|---|
| Mini-app QvaPay | `create_invoice` + `payInvoice` (saldo qUSD) | Webhook firmado |
| Web | Misma factura; el usuario paga la **URL de la factura** en qvapay.com o en la app | Webhook firmado |
| APK | Ídem web (abrir URL / QR) | Webhook firmado |
| Mini-app Telegram | Telegram Stars (`stars-payment` + `tg.openInvoice`) y factura QvaPay (URL compartible) | Webhook Telegram (Stars) / webhook QvaPay firmado |
| Manual | Comprobante → `LicenseRequest` → admin aprueba | Humana |
| Gift | Clave de 16 caracteres | Huella de dispositivo |

### 8.4 Cumplimiento, comisiones y contabilidad

- Cada pago QvaPay pasa controles de cumplimiento (sanciones, Travel Rule, **certificación OFAC
  del pagador si quien cobra es nacional cubano**) — mantener la documentación del desarrollador
  en regla es responsabilidad del orquestador (KYC).
- Existen **máximos por pago y por usuario en 24 h** para mini-apps: 1.00 USD/año está muy por
  debajo de cualquier límite — sin riesgo operativo.
- QvaPay puede aplicar comisiones/retenciones sobre los cobros: verificar en el panel de
  desarrollador la tabla vigente y anotarla aquí (`docs/plan-qvapay-miniapps.md` §8.4) antes del
  lanzamiento. **Pendiente** (§11-D5).
- Registro interno: `License` + `License.notes` (idempotencia) es la fuente de verdad; llevar un
  export mensual (transaction_uuid, usuario, fecha, importe) para conciliar con el panel QvaPay.

### 8.5 Proyección sencilla (escenario conservador)

Con 1 qUSD/año el objetivo no es el ingreso directo sino la **adopción masiva y sin fricción**
dentro del ecosistema cubano de pagos: 500 usuarios Pro/año = 500 qUSD/año de base + efecto
catálogo (descubrimiento orgánico en la app de QvaPay) + ascensor de precio futuro sin romper la
base (el precio se puede ajustar por ficha/Conversación una vez publicada, con aviso).

---

## 9. Riesgos y mitigaciones

| # | Riesgo | Prob. | Impacto | Mitigación |
|---|---|---|---|---|
| R1 | `User.telegramId` requerido rompe upsert QvaPay | Alto (seguro si no se migra) | Alto | Migración §6 desplegada ANTES de F3; backup Neon previo (`neon-backup.yml` existe) |
| R2 | Botón atrás no funciona en la mini-app (SPA sin history) | Alto si no se atiende | Alto (UX rechazada en revisión) | F2: `backButton.set` + evento → `goBack()`; probar en simulador |
| R3 | Simulador en blanco por CSP | Medio | Medio | F1: `frame-ancestors https://www.qvapay.com`; verificado con "No detectamos el puente" |
| R4 | Webhook no llega (callback mal configurado) | Medio | Alto (no se activan licencias) | Modo prueba + verificación con túnel en local; log de recibos en Sentry |
| R5 | Doble activación por webhook repetido | Bajo | Medio | Idempotencia `qvapay_charge:<uuid>` en `License.notes` (patrón Stars probado) |
| R6 | Mantener dos mini-apps (Telegram + QvaPay) duplica superficie de soporte y CSP | Bajo | Medio | Contornos ya aislados por plataforma (`platform.ts`); ambos webhooks idempotentes y probados; Telegram NO se retira (decisión 2026-11-09) |
| R7 | Rechazo en revisión (calidad/directrices) | Medio | Medio | Checklist §4.7 cumplido fase a fase; portada y ficha cuidadas; responder Conversación rápido |
| R8 | KYC del desarrollador pendiente o con restricciones | Bajo | Alto (bloquea todo) | F0.1 primero; sin KYC no se publica |
| R9 | QvaPay cambia la API/SDK (plataforma joven, v4.8.2) | Medio | Medio | Aislar todo el acceso en `src/lib/qvapay.ts` + tests contractuales; suscribirse a su canal de noticias |
| R10 | Precio 1 qUSD con comisiones que lo coman | Bajo (precio mínimo) | Bajo | Verificar tabla de comisiones (D5); el manual/gift cubre casos límite |
| R11 | `app-secret` filtrado | Bajo | Crítico | Solo en Vercel env (production/preview), nunca en cliente ni repo; rotación desde el panel si ocurre |
| R12 | APKs antiguas usando código de escritorio | Bajo | Bajo | Aviso en `/api/release` (update dialog) y en el login; auto-update ya empuja la nueva |

---

## 10. Cronograma estimado

| Semana | Hito | Fases |
|---|---|---|
| S1 | Panel QvaPay + KYC + App creada + secretos en Vercel | F0 |
| S1–S2 | Núcleo servidor (lib, webhook, CSP) + migración Prisma | F1 (+§6) |
| S2 | Contorno `qvapay` + provider/tema/atrás | F2 |
| S3 | Auth QvaPay mini-app | F3 |
| S3–S4 | Monetización (factura/pago/licencia) + Modo prueba | F4 |
| S4 | Vinculación web/APK por código | F5 |
| S5 | Limpieza v5.0: escritorio fuera + QvaPay como 2ª identidad en la mini-app de Telegram | F6 |
| S5–S6 | Pruebas integrales + vista previa móvil | F7 |
| S6 | Ficha + icono + portada → **envío a revisión** | F8 |
| S7+ | Publicación, anuncio, soporte, métricas | F9 |

*Estimación a dedicación compartida orquestador+GLM; los hitos de revisión de QvaPay no dependen
de nosotros.*

---

## 11. Decisiones abiertas para el orquestador

| ID | Decisión | Recomendación de GLM 5.3 |
|---|---|---|
| D1 | "CubaPay" = ¿marketplace de mini-apps de QvaPay (interpretación de §3)? ¿Y añadimos cobro manual en CUP vía Transfermóvil (CubaPay API) como cuarto método manual? | Confirmar interpretación QvaPay; el manual CUP ya cabe en `LicenseRequest` sin código nuevo |
| D2 | ~~Ventana de migración de Telegram~~ **RESUELTA (2026-11-09)**: Telegram se mantiene como canal permanente; no hay retirada ni ventana de migración | — |
| D3 | Login QvaPay en web/APK: ¿patrón de código (§5.2-C) o solo Google en web/APK? | Código: cumple literalmente "qvapay y google en web y móvil APK" sin exponer credenciales |
| D4 | ¿Google Play para la APK? Desarrolladores residentes en Cuba no pueden cobrar en Play (restricciones OFAC/embargo); hoy la APK se autodistribuye con auto-update | Mantener GitHub Releases + mini-app QvaPay como canales; reevaluar Play solo si cambia la situación o existe estructura en el extranjero |
| D5 | Comisiones QvaPay sobre cobros de mini-apps: obtener tabla vigente del panel | Documentarla en §8.4 antes de lanzar |
| D6 | ¿Renombrar el repo a `PalomaGest`? Con Telegram vigente, el nombre actual solo arrastra "Escritorio" (eliminado en F6); GitHub redirige automáticamente | Renombrar tras la publicación (F8) si se desea; actualizar links del README y Actions |
| D7 | ¿Icono/portada nuevos para la ficha (identidad "mini-app") o reutilizar los actuales? | Reutilizar icono 1024; encargar portada 16:9 con foto real de palomar |

---

## Apéndice A: referencia rápida del SDK window.QvaPay y de la API

```
// Puente (solo dentro de la app de QvaPay, en orígenes permitidos)
QvaPay.version                  // "1" (protocolo)
QvaPay.launchParams             // { slug, language }
QvaPay.ready()                  // quita el loader nativo
QvaPay.close()                  // cierra la mini-app
QvaPay.getTheme()               // { mode:'light'|'dark', colors:{bg,surface,text,primary} }
QvaPay.on('themeChanged'|'backButton'|'mainButton'|'headerAction', cb)

// Identidad
QvaPay.auth.requestLogin({ scopes:['profile','kyc'] })  // → { init_data, hash, scopes }
//   errores: USER_CANCELLED | NOT_ALLOWED (sin KYC / scope no marcado) | BUSY

// Pagos
QvaPay.payments.payInvoice(invoiceUuid)                 // → { status:'paid', transaction_uuid }
//   errores: INVOICE_APP_MISMATCH | FAILED | USER_CANCELLED | NOT_ALLOWED | BUSY | NETWORK

// UI
QvaPay.ui.header.set({ subtitle, actions:[{id,icon,label,badge?}] })  // ≤2 acciones
QvaPay.ui.colors.set({ header:'#RRGGBB', background:'#RRGGBB' })
QvaPay.ui.mainButton.set({ text, visible, loading, enabled })
QvaPay.ui.backButton.set({ visible })
QvaPay.ui.haptic('light'|'medium'|'heavy'|'success'|'warning'|'error')
QvaPay.ui.toast(msg, { type:'info'|'success'|'error' })

// Otros
QvaPay.openLink('https://…')    // navegador del sistema
QvaPay.share({ text })          // hoja nativa con qvapay.com/apps/<slug>
```

```
# API servidor (base https://api.qvapay.com)
POST /v2/create_invoice        # headers: app-id, app-secret
   { amount, description, remote_id, webhook?, expire_at? } → { transaction_uuid, … }
GET  /v2/transactions/:uuid    # consulta de factura
Webhook: POST { transaction_uuid, remote_id, status, amount, … }
   headers: x-qvapay-signature: sha256=<HMAC-SHA256(rawBody, app-secret)>, x-qvapay-timestamp
Catálogo (solo apps móviles, header x-qvapay-client-platform: android|ios):
GET /miniapps  → catálogo publicado (featured primero) · GET /miniapps/:slug
```

**Verificación de init_data (Node)** — implementación canónica de la doc oficial:

```javascript
const params = new URLSearchParams(initData)
const hash = params.get('hash'); params.delete('hash')
const dataCheckString = [...params.entries()]
  .sort(([a],[b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([k,v]) => `${k}=${v}`).join('\n')
const secretKey = crypto.createHmac('sha256', 'QvaPayMiniApp').update(appSecret).digest()
const expected  = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex')
crypto.timingSafeEqual(Buffer.from(expected,'hex'), Buffer.from(hash,'hex'))  // → true
```

## Apéndice B: fuentes consultadas

Todas consultadas el 2026-11-08:

1. QvaPay API Docs — Introducción: `https://www.qvapay.com/docs` (auth Bearer/app, rate limits, formato).
2. QvaPay Mini-apps — Inicio rápido: `https://www.qvapay.com/docs/miniapps` (concepto, requisitos KYC, componentes, estados).
3. QvaPay Mini-apps — SDK window.QvaPay: `https://www.qvapay.com/docs/miniapps/sdk` (API completa del puente, contenedor, versiones 3.7.x).
4. QvaPay Mini-apps — Identidad del usuario: `https://www.qvapay.com/docs/miniapps/identity` (requestLogin, init_data, verificación HMAC, scopes).
5. QvaPay Mini-apps — Cobros: `https://www.qvapay.com/docs/miniapps/payments` (create_invoice, payInvoice, webhook firmado, reglas).
6. QvaPay Mini-apps — Probar tu mini-app: `https://www.qvapay.com/docs/miniapps/testing` (simulador, Modo prueba, vista previa, troubleshooting).
7. QvaPay Mini-apps — Publicar: `https://www.qvapay.com/docs/miniapps/publishing` (estados, requisitos de ficha, portada, directrices de contenido, featured, suspensión).
8. QvaPay Mini-apps — Catálogo: `https://www.qvapay.com/docs/miniapps/catalog` (GET /miniapps, destacadas, preview del dueño).
9. QvaPay Payment Links: `https://www.qvapay.com/docs/payment-links` (enlaces de pago de usuario).
10. QvaPay (web oficial, P2P en vivo): `https://www.qvapay.com` — tasas CUP/USD del 7-nov-2026 (1.110–1.152 CUP/USD).
11. QvaPay — Descarga de la app: `https://www.qvapay.com/es/app` (Google Play + TestFlight iOS).
12. CubaPay API (servicio distinto, cobros Transfermóvil en CUP): `https://www.cubapay-api.com` y `/docs` (órdenes CUP, webhooks firmados, sin mini-apps).
13. Repositorio PalomaGest v4.2.0 (commit `8fd4857`): mapeo completo de código, `AGENTS-palomagest.md`, `docs/*`, `prisma/schema.prisma`.
14. Verificación en vivo con tokens de administración: GitHub API (repo/branches), Vercel API v9 (proyecto, dominios, env), Neon API v2 (org, proyecto `palomagest`).
