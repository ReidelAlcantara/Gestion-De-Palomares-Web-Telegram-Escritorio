# 🚀 Guía de Despliegue - PalomaGest en Vercel

## ⚡ Despliegue Rápido en Vercel

**La base de datos y dependencias se instalan automáticamente desde Vercel**

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new)

---

## Requisitos Previos

- Cuenta en [Vercel](https://vercel.com)
- Cuenta en [Neon](https://neon.tech) (PostgreSQL serverless)
- Bot de Telegram creado con [@BotFather](https://t.me/BotFather)
- Cuenta de GitHub (para conectar con Vercel)

---

## 1️⃣ Configurar Base de Datos (Neon PostgreSQL)

> ⚠️ **SEGURIDAD**: nunca escribas la URL real de conexión (con contraseña) en
> archivos del repositorio. Configúrala únicamente como variable de entorno
> `DATABASE_URL` en Vercel (Settings → Environment Variables). Si una credencial
> quedó expuesta en algún momento, **rótala desde la consola de Neon**.

Para crear/verificar:
1. Ir a [Neon Console](https://console.neon.tech)
2. Crear el proyecto y la base de datos (ej: `neondb`)
3. Copiar el connection string del **pooler** (recomendado para serverless) y
   configurarlo como `DATABASE_URL` en Vercel

---

## 2️⃣ Preparar Variables de Entorno

Crear archivo `.env.local` localmente (o mejor: configurar en Vercel → Settings → Environment Variables):

```env
# Base de datos Neon PostgreSQL (NO commitear este archivo)
DATABASE_URL="postgresql://usuario:password@host-pooler.neon.tech/neondb?sslmode=require"

# Token del Bot de Telegram (desde @BotFather)
TELEGRAM_BOT_TOKEN="123456789:ABCDefGHIjklMNOpqrsTUVwxyz"

# URL pública de la app (OBLIGATORIA para APK y deep-links de pago)
NEXT_PUBLIC_APP_URL="https://tu-app.vercel.app"

# Semilla secreta para licencias y JWT de sesión (generar aleatoriamente)
LICENSE_SECRET_SEED="tu-semilla-secreta-muy-segura-aqui-2025"

# Secret para cron jobs (OBLIGATORIA: los endpoints cron son fail-closed)
# Vercel la envía automáticamente como Authorization: Bearer en cada invocación
CRON_SECRET="cron-secret-aleatorio-123456"

# ID de Telegram del administrador (comandos /activar, aprobaciones)
ADMIN_TELEGRAM_ID="123456789"

# Secret del webhook de Telegram (setWebhook con secret_token; fail-closed).
# El registro se hace con scripts/set-telegram-webhook.mjs (v4.25.2) — ver
# la sección «Registrar el webhook del bot» de este documento.
TELEGRAM_WEBHOOK_SECRET="tu-webhook-secret"

# Cloudinary (subida de imágenes de palomas)
CLOUDINARY_CLOUD_NAME="tu-cloud-name"
CLOUDINARY_API_KEY="tu-api-key"
CLOUDINARY_API_SECRET="tu-api-secret"
```

---

## 3️⃣ Configurar Prisma para PostgreSQL

Actualizar `prisma/schema.prisma`:

```prisma
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
```

Ejecutar migración:
```bash
npx prisma migrate dev --name init
npx prisma generate
```

---

## 4️⃣ Desplegar en Vercel

### Opción A: CLI de Vercel

```bash
# Instalar Vercel CLI
npm i -g vercel

# Login
vercel login

# Desplegar
vercel --prod
```

### Opción B: Dashboard Web

1. Ir a [Vercel Dashboard](https://vercel.com/dashboard)
2. Click **Add New Project**
3. Importar desde GitHub
4. Seleccionar el repositorio `PalomaGest`
5. Configurar:
   - **Framework Preset**: Next.js
   - **Build Command**: `next build`
   - **Output Directory**: `.next`
6. Agregar variables de entorno (todas las de `.env.local`)
7. Click **Deploy**

---

## 5️⃣ Configurar Cron Jobs en Vercel

El archivo `vercel.json` ya incluye la configuración:

```json
{
  "crons": [
    {
      "path": "/api/notifications/process-pending",
      "schedule": "0 12 * * *"
    },
    {
      "path": "/api/statistics/monthly-snapshot",
      "schedule": "0 0 1 * *"
    }
  ]
}
```

- **Notificaciones**: se procesan una vez al día a las 12:00 UTC.
- **Snapshot mensual**: el día 1 de cada mes a las 00:00 UTC.

Ambos endpoints son **fail-closed**: exigen el header
`Authorization: Bearer $CRON_SECRET`. Vercel lo envía automáticamente
en cada invocación de cron SIEMPRE que la variable `CRON_SECRET` esté
configurada en el proyecto. Sin ella, los endpoints responden 401.

---

## 6️⃣ Configurar Telegram MiniApp

### Crear MiniApp en BotFather

1. Ir a [@BotFather](https://t.me/BotFather)
2. Enviar: `/mybots`
3. Seleccionar tu bot
4. Click **Bot Settings** > **Menu Button** > **Configure menu button**
5. Seleccionar **Open Web App**
6. Ingresar URL de tu app desplegada (ej: `https://palomagest.vercel.app`)

### Configurar Dominio

1. En BotFather, ir a **Bot Settings** > **Configure Web App** > **Configure domain**
2. Agregar dominio de Vercel (ej: `palomagest.vercel.app`)

### Registrar el webhook del bot (v4.25.2)

El bot recibe comandos, fotos, pagos y **las pulsaciones de TODOS sus botones inline**
(«✅ Conceder acceso» del login, «✅ Aprobar»/«❌ Rechazar» de licencias) por el webhook
`POST /api/webhooks/telegram`. El registro contra la Bot API de Telegram **no es
automático**: hay que llamar a `setWebhook` con la URL, el `secret_token` (firma que
exige la ruta, fail-closed 401 sin ella) y la lista de tipos de update.

> ⚠️ **Incidente v4.25.2 (por qué existe este paso documentado):** el registro se hizo a
> mano una sola vez (14-nov-2026) con `allowed_updates = [message, pre_checkout_query]`.
> Los botones inline llegaron después y Telegram descartaba los `callback_query` en
> origen: el botón «Conceder acceso» pulsaba en el vacío. El registro vivía fuera del
> repo y nadie notó la derivación. Ahora hay script + test de contrato en CI.

```bash
# Registrar (o corregir) el webhook + verificar con getWebhookInfo:
TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... \
  node scripts/set-telegram-webhook.mjs

# Solo verificar la sincronía (sin registrar):
TELEGRAM_BOT_TOKEN=... node scripts/set-telegram-webhook.mjs --check
```

- La lista de tipos vive en `src/lib/telegram-webhook-config.ts` (fuente única) y el
  test `telegram-webhook-updates.test.ts` rompe CI si script ↔ handler ↔ botones
  emitidos se desincronizan.
- **Rotación del secret**: `TELEGRAM_WEBHOOK_SECRET` en Vercel es `sensitive` (ilegible
  por API, por diseño). Si se pierde su valor, generar uno nuevo
  (`openssl rand -hex 32`), actualizarlo en Vercel, redesplegar y correr el script con
  el valor nuevo. OJO: cada `setWebhook` REEMPLAZA la configuración completa — el
  script se niega a correr sin secret para no dejar el webhook sin firma.

---

## 7️⃣ Configurar Cloudinary (Imágenes)

La subida de imágenes usa Cloudinary (ruta `/api/upload`):

1. Crear cuenta gratuita en [Cloudinary](https://cloudinary.com)
2. Copiar Cloud Name, API Key y API Secret del Dashboard
3. Agregar las variables `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` y
   `CLOUDINARY_API_SECRET` en Vercel

> Nota: Vercel Blob ya no se usa; las imágenes van a la carpeta `palomagest`
> de Cloudinary comprimidas a WebP desde el cliente.

---

## 8️⃣ Verificar Despliegue

### Endpoints operativos públicos (ítem 5 del informe, plan fase 4 §B2, v4.22.0)

Esta tabla documenta los endpoints **operativos** públicos — no toda la superficie sin
sesión. Corren sin sesión de usuario tres grupos, cada uno autenticado por su propio
mecanismo (barrido estático de las 90 rutas de `src/app/api/`, v4.22.0):

- **Operativos públicos** (esta tabla): `health`, `version`, `release` (fail-closed) y el
  catálogo `medical-knowledge` (nota de abajo) — no exponen nada sensible.
- **Login** (la credencial la aporta el proveedor o el canje, no una sesión):
  `POST /api/auth/telegram` y `POST /api/auth/telegram/exchange` (initData firmado por
  Telegram), `POST /api/auth/google` y `POST /api/auth/google/callback` (ID token firmado
  por Google), `POST /api/auth/exchange` (código de un solo uso emitido con sesión web) y
  el patrón WhatsApp Web de `POST /api/auth/telegram-link/start` + polling de
  `GET /api/auth/telegram-link/status` (la sesión la confirma una cuenta Telegram real
  desde el bot; todo rate-limited por IP).
- **Webhooks** (secreto compartido/firma propia, fail-closed sin ella):
  `POST /api/webhooks/telegram`, `POST /api/webhooks/qvapay` y `POST /api/webhooks/sentry`.

**El resto de `/api/**` exige sesión** (401 sin token) — verificado dinámicamente por el
smoke diario de producción sobre su manifiesto de rutas privadas (GETs + POST
seleccionados) y a nivel unitario por `auth-guard.test.ts` (401 ANTES de tocar la BD).
Ambas verificaciones están acotadas a su manifiesto, no son un inventario exhaustivo de
las 90 rutas. **No existe endpoint genérico en la raíz `/api`** (no hay
`src/app/api/route.ts`): la raíz responde 404, una decisión explícita del informe de
auditoría para evitar un handler catch-all sin contrato.

| Endpoint | Rol | Comportamiento esperado |
|---|---|---|
| `GET /api/health` | **Endpoint de salud** (P1-15/I-10): pinge la única dependencia crítica (Neon, `SELECT 1`) | `200 {status:'ok', db:'up', version, latencyMs}` o `503 {status:'error'}` — el código HTTP es lo que un monitor necesita. **Público a propósito**: no expone nada sensible y los healthchecks no deben pelear con auth. Lo consume `health-monitor.yml` (cada 30 min) |
| `GET /api/version` | Versión desplegada + changelog (alimentan el diálogo de actualización de la app) | `200 {version, changelog, timestamp}` |
| `GET /api/release` | Proxy de la última release APK del repo `PalomaGest-APK` (auto-actualización de la APK) | `200` **fail-closed** (PG-15): sin release verificable responde `available:false` + `reason` y `apkUrl:null` — nunca un APK sin digest verificable |
| `GET /api` (raíz) | **No existe** — sin endpoint genérico | `404` |

> El catálogo médico `GET /api/treatments/medical-knowledge` también es público y lleva
> `disclaimer` por contrato (ítem 4): cualquier consumidor del catálogo recibe el aviso
> veterinario, no solo la UI del formulario.

Contrato verificado por: compuerta estática `src/lib/__tests__/no-generic-api-endpoint.test.ts`
(la raíz no puede volver a crecer) + smoke diario de producción (`GET /api` raíz → 404).

### Checklist de Verificación:

- [ ] App abre desde el botón del bot de Telegram
- [ ] Registro automático con datos de Telegram funciona
- [ ] Subida de imágenes funciona (foto de paloma)
- [ ] Base de datos conectada (crear una paloma)
- [ ] Notificaciones programadas funcionan

### Comandos de Prueba:

```bash
# Probar autenticación
curl -X POST https://tu-app.vercel.app/api/auth/telegram \
  -H "Content-Type: application/json" \
  -d '{"initData":"test","username":"Test"}'

# Probar subida de imagen (después de autenticación)
curl -X POST https://tu-app.vercel.app/api/upload \
  -H "Content-Type: application/json" \
  -d '{"image":"data:image/jpeg;base64,/9j/4AAQ..."}'
```

---

## 🔧 Solución de Problemas

### Error: "Cannot find module"
```bash
rm -rf node_modules package-lock.json
npm install
```

### Error de base de datos:
```bash
# Verificar connection string
npx prisma validate
npx prisma db push
```

### App no carga en Telegram:
- Verificar URL en BotFather
- Verificar `NEXT_PUBLIC_APP_URL` coincide con la URL real
- Verificar CORS headers en `next.config.ts`

---

## 📋 Resumen de Archivos Creados/Modificados

| Archivo | Descripción |
|---------|-------------|
| `vercel.json` | Configuración de cron jobs |
| `.env.example` | Variables de entorno de ejemplo |
| `next.config.ts` | Headers CORS y config de imágenes |
| `src/components/providers/TelegramProvider.tsx` | Provider de Telegram SDK |
| `src/app/api/auth/telegram/route.ts` | API de autenticación Telegram |
| `src/app/api/upload/route.ts` | API de subida de imágenes |
| `src/app/api/notifications/process-pending/route.ts` | Cron job de notificaciones |
| `src/app/api/statistics/monthly-snapshot/route.ts` | Cron job de estadísticas |
| `src/components/screens/RegisterScreen.tsx` | Registro con autofill Telegram |
| `src/app/layout.tsx` | Integración TelegramProvider |

---

## 🎉 ¡Listo!

Tu app está configurada para funcionar como MiniApp de Telegram con:
- ✅ Autenticación automática con datos de Telegram
- ✅ Base de datos PostgreSQL serverless (Neon)
- ✅ Almacenamiento de imágenes (Vercel Blob)
- ✅ Notificaciones programadas
- ✅ Estadísticas mensuales automáticas
