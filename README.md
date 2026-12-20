<div align="center">

# 🕊️ PalomaGest

**Gestión integral de palomares** — palomas, cría, salud, capturas, finanzas y estadísticas.

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=next.js)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript)](https://www.typescriptlang.org)
[![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?style=flat-square&logo=prisma)](https://www.prisma.io)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-06B6D4?style=flat-square&logo=tailwindcss)](https://tailwindcss.com)
[![Licencia](https://img.shields.io/badge/Licencia-PolyForm--NC_1.0.0-blue?style=flat-square)](LICENSE)

**Web/PWA**: [gestiondepalomares.cu](https://gestiondepalomares.cu) · **APK Android**: auto-actualizable · **Mini-app QvaPay**: publicada y operativa · **Mini-app Telegram + bot**: operativos

</div>

---

## 📖 Descripción

PalomaGest es una aplicación móvil-first para colombicultores: registra cada paloma como un
*documento de identidad* vivo (genealogía, roles, bajas, historial inmutable), gestiona la
reproducción con reglas biológicas estrictas, el historial médico con vademécum, las capturas con
modo 100 % offline, las finanzas del palomar y un mercado común multiusuario, además de
estadísticas, competiciones y rankings con puntos canjeables.

Construida como **SPA de una sola ruta** con navegación por estado (Zustand) y un **motor offline
bidireccional** (Dexie + outbox idempotente), funciona idéntica en web/PWA, APK Android
(Capacitor) y como contenedor embebido (mini-apps).

> 🚀 **V5 LANZADA (5.0.0, 2026-12-20)**: la transformación completa — las ocho fases
> A→H de [`docs/plan-v5.md`](docs/plan-v5.md) cerradas sobre la base ultrasólida v4.26:
> **genética cuantificada** (COI tabular 5 generaciones, planificador de cruces, pedigrí
> profundo), **salud 2.0** (calendario preventivo por bot, período de retirada con
> compuerta de competición, botiquín), **capturas pro** (temporadas/jornadas offline,
> ranking de velocidad m/min, correlación clima), **liga digital** (clubes con tabla en
> vivo), **copiloto IA en español** (asistente sobre datos reales + informe semanal),
> **plaza de comunidad** (subastas anti-sniping, reputación, perfil público, insignias),
> **telemetría e integraciones** (pistas GPX/KML, chip/RFID, API v1 con tokens,
> exportación CSV) y **equipo + i18n ES/EN**. Monetización freemium real: **Free para
> siempre con límites / Pro 1 USD/año (1 qUSD · 50 ⭐ · 500 CUP)**.
> Historial QvaPay: [`docs/plan-qvapay-miniapps.md`](docs/plan-qvapay-miniapps.md).

### 🔐 Autenticación exclusiva por plataforma (v4.6.0)

| Plataforma | Métodos de autenticación |
|---|---|
| **Web / PWA** | **Telegram** (código confirmado en el bot) o **Google (Gmail)** |
| **APK Android** | **Telegram** (código confirmado en el bot) o **Google (Gmail)** |
| **Mini-app de Telegram** | **Exclusivamente Telegram** (initData firmada) |
| **Mini-app de QvaPay** | **Exclusivamente QvaPay** (init_data firmado) |

Login web/APK con Telegram (patrón WhatsApp Web): la app muestra un código
de 6 caracteres (10 min) + el enlace `t.me/<bot>?start=web-<código>`; el
usuario pulsa **«✅ Conceder acceso»** en el bot y la sesión JWT de 30 días
se entrega automáticamente al navegador que la espera
(`/api/auth/telegram-link/start|status`). El bot también responde a `/start`
con la bienvenida y el botón que abre la mini-app.

### 🛡️ Validación de la initData (v4.8.1)

La firma de la initData de la mini-app se valida en **una sola lib**
(`src/lib/telegram-initdata.ts`) que usan el login, todas las rutas API
del canal (`extractUserId`) y el canal de contacto del pago manual:

- **Ventana de 7 días**: Telegram mantiene vivo el webview de la mini-app
  en segundo plano y su `auth_date` envejece sin que reabrirla lo recargue;
  con la ventana vieja de 24 h el canal entero caía en 401 al día
  siguiente. La firma HMAC del bot sigue siendo obligatoria.
- **Multi-bot opcional**: `TELEGRAM_BOT_TOKEN_ALT` (varios tokens
  separados por coma) acepta initData firmada por otros bots — si la
  mini-app se muda de bot basta añadir su token como env.
- **Motivo del rechazo** (`expired` / `invalid-signature` / `no-user`) en
  logs y en el 401 del login, para que el usuario vea la guía correcta:
  sesión caducada → cerrar la mini-app con ✕ y reabrir; bot no
  coincidente → avisar al administrador.

> ⚠️ **Lección (v4.8.1)**: en `@telegram-apps/init-data-node` 1.2.2
> `validate()` retorna `undefined` cuando la firma es válida — NO
> retorna los datos parseados. Leer `user` de su retorno provocó el bug
> «el login rebotaba para todas las cuentas» (13 días enmascarado por
> el login con QvaPay/Google). El usuario se extrae de los parámetros
> firmados tras validar; `parse()` tampoco sirve (exige `signature`).

## ✨ Módulos

| # | Módulo | Qué hace |
|---|---|---|
| 1 | **Mi Palomar** | Fichas de palomas con genealogía, sexo/rol por edad, bajas (muerte/pérdida/venta) y recuperación, historial inmutable |
| 2 | **Reproducción** | Máquina de estados del cruce (registro → huevos → incubación → pichones → completado/fallido), registro automático de pichones |
| 3 | **Tratamientos** | Vademécum ampliado (14 fichas con prevención y temporada), planes con pacientes multi-selección, calendario, anti-duplicados · **V5 Salud 2.0**: calendario sanitario anual con recordatorios por bot, período de retirada (compuerta de competición) y botiquín con vencimientos (Pro) |
| 4 | **Capturas** | Registro offline de capturas agrupadas por palomo seductor, datos de clima · **V5 Capturas pro**: temporadas con jornadas (punto de suelta, distancia, hora) con ciclo completo offline, ranking de VELOCIDAD en m/min por temporada y jornada, rivalidades opt-in, entrenamientos con grupo y correlación clima en Estadísticas |
| 5 | **Competiciones** | Competiciones globales, rankings de capturas, puntos canjeables por licencia |
| 6 | **Compra-Venta** | Transacciones del palomar con balance financiero + **mercado común** multiusuario |
| 7 | **Estadísticas** | Recharts + snapshots mensuales automáticos |
| 8 | **Configuración** | Perfil, listas configurables (colores/razas/clima/…), import/export JSON, panel de sync |
| 9 | **Licencia** | Freemium real (v4.7.0): Free para siempre — 8 palomas, 2 reproducciones, 2 tratamientos, 2 capturas, 2 transacciones, 2 publicaciones del mercado, 1 plan preventivo activo, 2 temporadas, 4 jornadas abiertas, 2 entrenamientos · Pro anual 4 USD: 4 qUSD (QvaPay) · 200 ⭐ (Telegram) · 1000 CUP transferencia automatizada contra el bot · gift |

### 🏦 Activación manual automatizada (v4.5.0)

Método para usuarios en Cuba (transferencia bancaria en CUP), gestionado end-to-end por el bot:

1. El usuario solicita la «Solicitud Directa» en la app (Licencia) → se registra la solicitud con un **código corto `LQ-XXXXX`** válido para cualquier identidad (Telegram, QvaPay o email — nunca más `Telegram ID: null`).
2. El **bot le envía automáticamente la tarjeta bancaria** (número, móvil a confirmar, titular, banco e importe en CUP fijado al solicitar) con los pasos del pago.
3. El usuario paga y **envía la captura del comprobante como foto al bot** → se asocia a su solicitud y llega reenviada al administrador con todo el contexto.
4. El administrador aprueba con el **botón ✅ de la notificación**, con `/activar LQ-XXXXX` o la rechaza con `/rechazar LQ-XXXXX`; `/solicitudes` lista los pendientes.

La tarjeta, el móvil a confirmar y el importe se configuran con las variables `MANUAL_PAYMENT_CARD`, `MANUAL_PAYMENT_MOBILE`, `MANUAL_PAYMENT_HOLDER`, `MANUAL_PAYMENT_BANK` y `MANUAL_PAYMENT_PRICE_CUP` (ver [`.env.example`](.env.example)) — sin tocar código. En producción (Vercel) ya están configuradas la tarjeta, el móvil a confirmar y el importe (**1000 CUP/año**, v4.8.0); sin env, el bot usa el default 1000 de `src/lib/pricing.ts`.

### 🕊️ Ficha del ejemplar (v4.4.0)

El perfil de cada paloma es un documento de identidad completo:

- **Ficha PDF profesional** (A4, generada en el dispositivo con jsPDF —
  funciona sin red): foto, chips, datos, pedigree, historiales de cría,
  salud y capturas, observaciones, resumen numérico y paginación.
- **Compartir**: PDF por el menú del sistema (WhatsApp/Telegram como
  destinos), resumen de texto directo a `wa.me`/`t.me`, o copiar al
  portapapeles.
- **Enlace público `/p/[token]`** (opcional, revocable): página web con la
  ficha para quien no tiene la app — el PDF lleva su **QR** y los mensajes
  de WhatsApp/Telegram la URL. Solo muestra datos básicos + nombre del
  palomar (nunca contacto).
- **Pedigree de 3 generaciones** visual (abuelos → padres → ejemplar),
  navegable, también impreso en el PDF.
- **Estadísticas reproductivas**: cruces, pichones, promedio por camada y
  tasa de éxito en la pestaña Cría.
- **Detector de consanguinidad**: al elegir pareja en Nueva Cría, aviso
  temprano de parentesco (hermanos, medios hermanos, primos o
  ascendiente directo) con los ancestros comunes — informa, no bloquea.
- **Galería de fotos** (hasta 12 por ejemplar) con lightbox; la subida
  usa el mismo flujo Cloudinary que la foto principal.

## 🧱 Stack y arquitectura

```
┌───────────────────────── Clientes (mismo core SPA) ─────────────────────────┐
│  Web / PWA (gestiondepalomares.cu)   ·   APK Android (Capacitor 8)          │
│  Mini-app QvaPay (roadmap)           ·   [Telegram MiniApp — en retirada]   │
└──────────────┬──────────────────────────────────────────────────────────────┘
               │  JWT Bearer (30 días) · Authorization header
┌──────────────▼──────────────────────────────────────────────────────────────┐
│  Next.js 16 (App Router) · React 19 · Tailwind 4 · shadcn/ui · Zustand      │
│  67 rutas API (/src/app/api/**) · guardián único extractUserId()            │
│  Motor offline: Dexie (espejos + outbox FIFO) ⇄ /api/sync/{pull,push}       │
└──────┬───────────────────────┬───────────────────────────┬──────────────────┘
       │                       │                           │
   Neon PostgreSQL         Cloudinary                 Webhooks firmados
   (Prisma 7, adapter-pg)  (imágenes)                 (QvaPay / Telegram)
```

- **Autenticación**: JWT propio HMAC-SHA256 con `tokenVersion` (revocación) · login Google GIS
  (redirect) · login QvaPay mini-app (init_data firmado, roadmap) · [código de escritorio — en
  retirada].
- **Seguridad**: CSP estricta, COOP/CORP, rate-limit global por IP + por endpoint, firmas en
  tiempo constante, idempotencia de pagos.
- **Calidad**: Vitest (unit) · Playwright (e2e smoke) · Sentry · Vercel Analytics · GitHub
  Actions CI + backup diario de Neon.
- **APK**: build estático (`MOBILE_BUILD=1`) + shell Capacitor con auto-actualización desde
  GitHub Releases (`/api/release`).

## 🚀 Puesta en marcha (desarrollo)

```bash
# 1. Dependencias
npm install

# 2. Variables de entorno
cp .env.example .env.local   # y completar (ver tabla abajo)

# 3. Base de datos (Neon PostgreSQL)
npm run db:deploy            # prisma migrate deploy
#   o bien, para desarrollo con migraciones nuevas:
npm run db:migrate

# 4. Servidor
npm run dev                  # http://localhost:3000

# 5. Tests
npm test                     # unitarios (Vitest)
npm run test:e2e             # e2e (Playwright, requiere app corriendo)
```

### Variables de entorno (resumen)

| Variable | Uso | Requerida |
|---|---|---|
| `DATABASE_URL` | Neon PostgreSQL (pooler + `sslmode=require`) | ✅ |
| `LICENSE_SECRET_SEED` | Semilla de firma JWT y licencias | ✅ |
| `NEXT_PUBLIC_APP_URL` | URL pública (metadata, deep links) | ✅ |
| `GOOGLE_CLIENT_ID` / `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Login con Google | ✅ |
| `ADMIN_EMAIL` | Cuenta administradora | ✅ |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_WEBHOOK_SECRET` / `ADMIN_TELEGRAM_ID` | Bot: mini-app de Telegram, pagos Stars, flujo manual y comandos del admin | ✅ |
| `MANUAL_PAYMENT_CARD` / `MANUAL_PAYMENT_MOBILE` / `MANUAL_PAYMENT_HOLDER` / `MANUAL_PAYMENT_BANK` / `MANUAL_PAYMENT_PRICE_CUP` | Tarjeta bancaria, móvil a confirmar e importe CUP (1000/año desde v4.8.0) del pago manual automatizado | ✅ tarjeta, móvil y precio CUP (titular y banco opcionales) |
| `CLOUDINARY_*` | Subida de imágenes | ✅ |
| `QVAPAY_APP_ID` / `QVAPAY_APP_SECRET` / `QVAPAY_APP_UUID` / `QVAPAY_MINIAPP_SLUG` | Mini-app y cobros QvaPay (roadmap F0–F4) | 🔜 |
| `CRON_SECRET`, `SENTRY_DSN`, `GITHUB_RELEASE_REPO`… | Ver [`.env.example`](.env.example) | — |

### Scripts principales

| Comando | Qué hace |
|---|---|
| `npm run dev` / `build` / `start` | Desarrollo / build web / producción |
| `npm run vercel-build` | Build para Vercel (prisma generate + migrate deploy + next build) |
| `npm run mobile:build` / `mobile:sync` / `mobile:open` | Build estático, sync y apertura de Android Studio (Capacitor) |
| `npm run db:push` / `db:migrate` / `db:deploy` | Prisma push / migración dev / deploy |
| `npm test` / `test:e2e` / `lint` | Vitest / Playwright / ESLint |

## 📦 Despliegue e infraestructura

| Pieza | Servicio | Notas |
|---|---|---|
| Hosting web/PWA | **Vercel** | Dominio propio `gestiondepalomares.cu` (+`www`) verificado; crons en `vercel.json` |
| Base de datos | **Neon PostgreSQL** | Proyecto `palomagest` (us-east-1, PG 17); backup diario (Actions) |
| Imágenes | **Cloudinary** | Aisladas por carpeta de usuario |
| Distribución APK | **GitHub Releases** (repo `PalomaGest-APK`) | Auto-actualización in-app |
| Mini-app QvaPay | **QvaPay** | Orígenes permitidos: `gestiondepalomares.cu` (roadmap) |
| Monitoreo | Sentry + Vercel Analytics | DSN en env |

Flujo: push a `main` → CI (lint + tests) → deploy Vercel (`vercel-build`) → migraciones
aplicadas automáticamente. La APK se compila, firma y publica automáticamente al subir
`VERSION` en el repo [PalomaGest-APK](https://github.com/ReidelAlcantara/PalomaGest-APK)
(ver [`docs/release-v4.8.1-apk.md`](docs/release-v4.8.1-apk.md) y
[`docs/CAPACITOR-APK.md`](docs/CAPACITOR-APK.md)).

## 🗂️ Estructura del proyecto

```
src/
├── app/                  # App Router: page.tsx (SPA) + api/** (67 rutas)
│   └── api/              # auth (google/qvapay-telegram-desktop), license, sync,
│                         # pigeons, breedings, treatments, captures, transactions,
│                         # competitions, rankings, market, points, statistics,
│                         # notifications, settings, upload, webhooks, admin…
├── components/
│   ├── screens/          # 27 pantallas (splash, landing, auth/, modules/)
│   ├── pigeon|breeding|treatment|capture|transaction/   # componentes de módulo
│   ├── layout/           # AppShell, Header, Drawer, BottomNav, CommandPalette…
│   ├── providers/        # Theme, Auth, Telegram (retirada), Sync
│   └── ui/               # shadcn/ui
├── lib/                  # auth (JWT), api (apiFetch), platform, sync/ (motor offline),
│                         # rate-limit, google-auth-server, apk-updater…
├── store/                # Zustand (app-store: navegación y sesión)
└── hooks/
prisma/                   # schema.prisma + migraciones
android/                  # Proyecto Capacitor (APK)
scripts/                  # build-mobile, generate-icons…
docs/                     # TODA la documentación: biblia (AGENTS-palomagest.md), auditorías,
                          # guías de release/deploy, planes — ver AGENTS.md (directrices)
tests/                    # e2e (Playwright)
```

## 📚 Documentación

| Documento | Contenido |
|---|---|
| [`AGENTS.md`](AGENTS.md) | **Directrices del repositorio**: reglas vinculantes de desarrollo, versionado, flujo git/CI/Vercel y APK |
| [`docs/AGENTS-palomagest.md`](docs/AGENTS-palomagest.md) | Biblia del producto: diseño, reglas de negocio, esquema, rutas API |
| [`docs/plan-qvapay-miniapps.md`](docs/plan-qvapay-miniapps.md) | **Plan maestro**: mini-app QvaPay, auth, monetización Free/Pro 1 qUSD |
| [`docs/plan-v5.md`](docs/plan-v5.md) | **Plan maestro V5** (vigente): los 8 pilares, fases A–H y registro de ejecución |
| [`docs/v5-fase-c-salud.md`](docs/v5-fase-c-salud.md) | Módulo Salud 2.0 (Fase C): calendario sanitario, retirada, botiquín — reglas del pilar |
| [`docs/ESTADO-DESARROLLO.md`](docs/ESTADO-DESARROLLO.md) | **Estado de ejecución fase a fase** (F0–F9) y decisiones técnicas del plan QvaPay |
| [`CHANGELOG.md`](CHANGELOG.md) | Historial de versiones |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) / [`docs/INSTRUCCIONES-INSTALACION.md`](docs/INSTRUCCIONES-INSTALACION.md) | Despliegue e instalación |
| [`docs/CAPACITOR-APK.md`](docs/CAPACITOR-APK.md) / `docs/release-*-apk.md` | Build y firma de la APK |
| [`docs/auditoria-v4.2.0.md`](docs/auditoria-v4.2.0.md) | Auditoría de seguridad/calidad v4.2.0 |

## 🤝 Contribución y convenciones

- **Idioma**: todo el código, comentarios, UI y documentación en **español**; identificadores en
  inglés.
- **Commits**: Conventional Commits con alcance y descripción en español
  (`feat(auth): …`, `fix(sync): …`, `docs: …`).
- **Reglas de negocio** (reproducción, bajas, duplicados de tratamiento) son **absolutas**: ver
  `docs/AGENTS-palomagest.md` §7–§9 antes de tocar módulos.
- Toda mutación de datos pasa por `syncMutate()` (offline-first). No llamar a la API REST
  directamente desde UI nueva.
- PRs a `main` con CI verde (lint + unit). Los cambios de esquema requieren migración Prisma
  reversible y backup previo.

## 👥 Autores

- **Reidel Alcantara Castellano** — orquestador y propietario
- **GLM 5.3** — desarrollador compañero (Z.ai)

## ⚖️ Licencia

Código fuente bajo **PolyForm Noncommercial 1.0.0** (ver [`LICENSE`](LICENSE)): uso, estudio,
modificación y redistribución permitidos **solo con fines no comerciales**, siempre conservando
este aviso. **Todo uso comercial requiere licencia expresa y por escrito del autor** — escribir
a Reidel Alcantara Castellano. © 2026 Reidel Alcantara Castellano. Todos los derechos
comerciales reservados.
