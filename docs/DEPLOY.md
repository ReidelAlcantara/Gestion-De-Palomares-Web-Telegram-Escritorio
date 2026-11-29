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

# Secret del webhook de Telegram (setWebhook con secret_token; fail-closed)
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
