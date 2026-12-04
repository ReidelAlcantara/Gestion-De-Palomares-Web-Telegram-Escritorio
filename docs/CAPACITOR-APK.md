# 📱 Guía Completa — APK Android con Capacitor

Esta guía te lleva paso a paso desde el código hasta un APK instalable en cualquier Android.

## 🎯 Resumen

- **Estrategia**: Opción B — build estático empaquetado en APK
- **Distribución**: APK directo descargable (no Play Store)
- **Package ID**: `com.ada.palomagest.com`
- **Herramienta**: Capacitor 8 + Android Studio

## 📋 Prerrequisitos

1. **Android Studio instalado** ✓ (ya lo tienes)
2. **Java JDK 17+** (viene con Android Studio)
3. **Android SDK** (viene con Android Studio, API 23+)
4. **Node.js 18+** y npm

## 🔧 Configuración inicial (una sola vez)

### Paso 1: Crear el proyecto Android en Capacitor

```bash
cd /ruta/al/proyecto/Gestion-De-Palomares-Web-Telegram-Escritorio

# Crear la carpeta android/ (proyecto Android nativo)
npx cap add android
```

Esto genera la carpeta `android/` con un proyecto Gradle completo.

### Paso 2: Copiar iconos de la app

Los iconos ya están generados en `android-assets/`. Para copiarlos al proyecto Android:

```bash
# Instalar la herramienta de assets de Capacitor
npm install -D @capacitor/assets

# Generar todos los iconos (launcher, splash, status bar) en android/
npx @capacitor/assets generate --android
```

Esto toma `android-assets/icon-*.png` y los coloca en las densidades correctas (`mipmap-mdpi`, `mipmap-hdpi`, etc.).

### Paso 3: Verificar capacitor.config.ts

El archivo `capacitor.config.ts` ya está configurado con:
- `appId: 'com.ada.palomagest.com'`
- `appName: 'PalomaGest'`
- `webDir: 'out'` (donde Next.js genera el build estático)

---

## 🚀 Generar el APK (cada vez que quieras actualizar)

### Paso 1: Build estático del frontend

```bash
# Genera /out con HTML/CSS/JS estático (sin API routes, sin PWA)
# Las API routes se excluyen automáticamente durante el build y se restauran al terminar
NEXT_PUBLIC_APP_URL="https://gestion-de-palomares-web-telegram-e.vercel.app" npm run mobile:build
```

> El script `mobile:build` (scripts/build-mobile.mjs) activa el modo móvil en
> `next.config.ts` (variable MOBILE_BUILD=1), excluye temporalmente `src/app/api`
> (las API viven en Vercel y un export estático no puede empaquetarlas) y ejecuta
> `next build --webpack`. Al terminar — exitoso o no — las API routes se restauran.

### Paso 2: Sincronizar con Android

```bash
# Copia /out a android/app/src/main/assets/public/
# y actualiza plugins nativos
npx cap sync android
```

### Paso 3: Abrir en Android Studio

```bash
npx cap open android
```

Android Studio se abre con el proyecto.

### Paso 4: Generar APK debug (rápido, para pruebas)

En Android Studio:
1. Menu **Build → Build Bundle(s) / APK(s) → Build APK(s)**
2. Espera a que compile (1-3 min la primera vez)
3. Click en **"locate"** en la notificación cuando termine
4. El APK está en `android/app/build/outputs/apk/debug/app-debug.apk`

### Paso 5: Generar APK release (firmado, para distribución)

En Android Studio:
1. Menu **Build → Generate Signed Bundle / APK...**
2. Selecciona **APK** → Next
3. **Key store path** → **Create new...** (solo la primera vez)
   - Path: `/ruta/donde/guardar/palomagest.jks`
   - Password: una contraseña segura (NO la pierdas)
   - Alias: `palomagest`
   - Key password: misma contraseña
   - Validity (years): **25**
   - Name: Reidell Alcantara
   - Organization: PalomaGest
   - Country: CU
4. Selecciona **release** → Finish
5. El APK firmado está en `android/app/build/outputs/apk/release/app-release.apk`

---

## 📲 Distribuir el APK

### Opción A: Descarga directa desde tu web
1. Sube `app-release.apk` a tu hosting (Vercel, GitHub Releases, etc.)
2. Crea un link de descarga en la landing: `<a href="/apk/palomagest.apk" download>`
3. Los usuarios lo descargan, abren el archivo, aceptan "orígenes desconocidos"

### Opción B: Compartir por Telegram
1. Sube el APK a un chat de Telegram
2. Los usuarios lo descargan y abren desde el gestor de archivos

### Opción C: GitHub Releases
1. En GitHub: **Releases → Draft a new release**
2. Sube el APK como asset
3. Comparte el link de descarga directa

---

## 🔑 Variable de entorno para la APK

La APK necesita saber a qué URL de Vercel llamar para las APIs. Esto se configura en `NEXT_PUBLIC_APP_URL`:

### En build local (para APK):

```bash
# Crear .env.mobile.local antes de hacer mobile:build
echo 'NEXT_PUBLIC_APP_URL="https://gestion-de-palomares-web-telegram-e.vercel.app"' > .env.mobile.local

# O pasarlo como variable de entorno en el comando:
NEXT_PUBLIC_APP_URL="https://gestion-de-palomares-web-telegram-e.vercel.app" npm run mobile:build
```

### En Vercel (para web):
Ya está configurado en el dashboard de Vercel → Settings → Environment Variables.

## 🛡️ CORS del WebView nativo (contrato obligatorio — lección v4.25.1)

La APK sirve el bundle desde el WebView con origen `https://localhost`
(androidScheme https de Capacitor) y llama a la API de
`gestiondepalomares.cu` de forma **cross-origin**: cada `apiFetch` dispara un
**preflight OPTIONS** y el navegador/WebView exige que TODA cabecera solicitada
figure en `Access-Control-Allow-Headers` del proxy (`src/proxy.ts`).

`apiFetch` adjunta SIEMPRE `X-Palomagest-Platform` (telemetría de plataforma
que consume `/api/feedback`). Esa cabecera faltaba de la lista entre la fase 1
de sesiones y v4.25.0: el WebView rechazaba el preflight y **toda la API
moría dentro de la APK** — el login con Telegram fallaba en el primer POST y
el de Google fallaba al validar la sesión tras el App Link de retorno (en web
nada se notaba: same-origin, sin preflight). El fix va anclado a un test de
paridad: la lista de cabeceras del cliente está exportada en el propio proxy
(`CLIENT_SENT_HEADERS`) y `csp-middleware.test.ts` exige que cada una figure
en el allowlist — si `apiFetch` gana una cabecera nueva, el CI obliga a
ampliar el CORS en el mismo cambio.

**Regla**: cualquier cabecera que el cliente añada a `apiFetch`/`fetch`
cross-origin debe entrar a `CORS_HEADERS` (y a `CLIENT_SENT_HEADERS`) en el
mismo commit.

---

## 🔄 Auto-actualización de la APK (desde v3.6.0)

La app Android **comprueba automáticamente** al iniciarse si hay una versión
nueva publicada en GitHub Releases y permite actualizarse sin salir de la app:

```
APK al iniciar ──► GET /api/release (Vercel) ──► proxy GitHub Releases
                        │
                        ▼
          ¿versión del release > versión compilada?
                        │ sí
                        ▼
        Dialog: [Actualizar ahora] / [Después]
                        │
                        ▼
   Permiso "Instalar apps desconocidas" (Android 8+)
                        │
                        ▼
   Descarga del APK (DownloadManager, progreso visible)
                        │
                        ▼
   Instalador nativo de Android (instala sobre la app)
```

### Componentes del sistema

| Pieza | Archivo | Rol |
|-------|---------|-----|
| Proxy de releases | `src/app/api/release/route.ts` | Consulta GitHub Releases con caché de 5 min |
| Lib JS del updater | `src/lib/apk-updater.ts` | Registro del plugin + orquestación |
| Dialog de actualización | `src/components/layout/UpdateDialog.tsx` | UI: "Actualizar ahora" / "Después" + progreso |
| Plugin nativo | `android/app/src/main/java/.../ApkUpdaterPlugin.java` | DownloadManager + FileProvider + instalador |
| Chequeo manual | `ConfiguracionScreen.tsx` | Botón "Comprobar actualizaciones" |

### Publicar una actualización (AUTOMÁTICO desde v4.8.2)

Desde la v4.8.2 la publicación es **automática**: el workflow
[`release-apk.yml`](https://github.com/ReidelAlcantara/PalomaGest-APK/blob/main/.github/workflows/release-apk.yml)
del repo público `PalomaGest-APK` compila, firma y publica solo, usando el
`GITHUB_TOKEN` efímero de Actions (sin tokens personales):

1. **Sube la versión** en `src/lib/version.ts` (`APP_VERSION`), `package.json`
   y `android/app/build.gradle` (`versionName` + `versionCode` con la regla
   `major·10000 + minor·100 + patch`, p. ej. 4.8.2 → `40802`) — push a `main`
   (el deploy de Vercel sale solo).
2. **Actualiza `VERSION`** en `PalomaGest-APK` con la misma versión (y su
   entrada en `CHANGELOG-APK.md`, que se usa como notas de la release) — push.
3. El CI hace el resto: build estático → `cap sync` → `assembleRelease`
   firmada (keystore v2 desde Secrets) → verificación de huella y versionCode
   → release `vX.Y.Z` con asset `PalomaGest-vX.Y.Z.apk`.

Las APKs instaladas la detectan vía `/api/release` (caché de 5 min) y ofrecen
la actualización in-app. El pipeline es idempotente (release existente = verde
sin compilar) y tiene opción `force` y lanzamiento manual desde la pestaña
Actions. El procedimiento manual de abajo queda como **respaldo**.

### Publicar una actualización (procedimiento manual — respaldo)

Para que las APKs instaladas detecten e instalen una nueva versión:

1. **Sube la versión** en `src/lib/version.ts` (`APP_VERSION`) y en `package.json`
2. **Compila la APK** nueva (pasos de arriba) con la misma keystore de firma
3. **Despliega el backend** a Vercel (`/api/release` debe conocer la versión nueva)
4. **Crea el release** en el repo público `ReidelAlcantara/PalomaGest-APK`:
   - Tag: `vX.Y.Z` (exactamente la misma versión que compilaste)
   - Asset: `PalomaGest-vX.Y.Z.apk` (el .apk firmado)

Al abrir la app, los usuarios verán el dialog con el changelog y podrán
descargar e instalar la actualización directamente.

### Notas del plugin nativo

- El plugin `ApkUpdater` usa `DownloadManager` de Android (descarga en segundo
  plano con notificación del sistema) y `FileProvider` para pasar el APK al
  instalador (`ACTION_VIEW` + MIME `application/vnd.android.package-archive`).
- Requiere el permiso `REQUEST_INSTALL_PACKAGES` en `AndroidManifest.xml`
  (ya incluido). Android 8+ pedirá al usuario activar "Instalar apps
  desconocidas" para PalomaGest la primera vez; el dialog lo guía.
- El APK se descarga al almacenamiento privado de la app
  (`getExternalFilesDir(DIRECTORY_DOWNLOADS)`) — no requiere permisos de
  almacenamiento.
- En web/PWA/Telegram el updater es un no-op: el dialog clásico de
  "recargar para actualizar" sigue funcionando igual.

## 🔐 Firma de releases (keystore)

La APK se firma con la keystore **v2** (`palomagest-release-v2.jks`, renovada
el 2026-11-10 tras tratar la anterior como comprometida — ver el `LEEME.txt`
que la acompaña; huella pública SHA-256
`2F:16:CA:7B:56:53:0A:75:AF:6B:2C:5F:01:1F:04:FA:96:C5:D7:14:EB:F4:13:84:AE:E5:A0:04:92:EE:7F:2A`).
La configuración de firma vive en `android/app/build.gradle` y lee
`android/palomagest.properties` (**local, fuera de git**; plantilla en
`palomagest.properties.example`). En CI, la keystore y las contraseñas viven en
los **GitHub Secrets** del repo `PalomaGest-APK` (nunca en ningún repo) y el
pipeline verifica la huella del certificado antes de publicar.
**IMPORTANTE**: usa siempre la misma keystore — si cambias la firma, Android
exigirá desinstalar la app antes de instalar la actualización (los usuarios
pierden la sesión local).

## 🐛 Solución de problemas

### "Configuration 'compile' is obsolete"
Abre `android/build.gradle` y actualiza las dependencias. Capacitor 8 ya usa las nuevas configs.

### "Cannot find module '@capacitor/android'"
```bash
npm install @capacitor/android
npx cap sync android
```

### El APK muestra pantalla en blanco
1. Verifica que `out/index.html` existe después de `mobile:build`
2. Abre `android/app/src/main/assets/public/index.html` — debería tener contenido
3. Revisa los logs con `adb logcat | grep -i capacitor` mientras la app corre

### Las API calls fallan en la APK
1. Verifica que `NEXT_PUBLIC_APP_URL` estaba seteada durante `mobile:build`
2. Abre Chrome DevTools via `chrome://inspect` desde tu PC con la app corriendo en el dispositivo
3. Revisa la pestaña Network — las calls deben ir a `https://gestion-de-palomares-web-telegram-e.vercel.app/api/...`

### Las notificaciones de Telegram no llegan en la APK
Las notificaciones se siguen enviando vía Telegram Bot (no push notifications nativas). El usuario debe tener Telegram instalado en el mismo teléfono.

---

## 🔄 Flujo de actualización

Cuando hagas cambios en el código web y quieras actualizar la APK:

```bash
# 1. Build estático actualizado
NEXT_PUBLIC_APP_URL="https://gestion-de-palomares-web-telegram-e.vercel.app" npm run mobile:build

# 2. Sincronizar con Android
npx cap sync android

# 3. Abrir Android Studio y generar APK de nuevo
npx cap open android
# Build → Generate Signed APK
```

---

## 📊 Estructura de archivos creada

```
Gestion-De-Palomares-Web-Telegram-Escritorio/
├── capacitor.config.ts          # Config de Capacitor (appId, webDir, plugins)
├── next.config.mobile.ts        # Config de Next.js para build estático
├── android-assets/              # Iconos fuente para generar mipmap-*
│   ├── icon-background.png
│   ├── icon-foreground.png
│   ├── icon-maskable.png
│   └── icon-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}.png
├── android/                     # Generado por `npx cap add android` (no versionar)
│   ├── app/
│   │   ├── src/main/assets/public/   # Aquí se copia /out tras `cap sync`
│   │   ├── src/main/java/com/ada/palomagest/com/
│   │   └── build.gradle
│   └── ...
└── out/                         # Generado por `npm run mobile:build` (no versionar)
```

---

## ✅ Checklist final

- [ ] `npx cap add android` ejecutado (carpeta `android/` creada)
- [ ] `npx @capacitor/assets generate --android` ejecutado (iconos copiados)
- [ ] `NEXT_PUBLIC_APP_URL` seteada al hacer `mobile:build`
- [ ] `npm run mobile:build` generó carpeta `out/` con `index.html`
- [ ] `npx cap sync android` copió `out/` a `android/app/src/main/assets/public/`
- [ ] Android Studio abrió el proyecto sin errores
- [ ] Build → Build APK generó `app-debug.apk` instalable
- [ ] APK instalado en dispositivo de prueba y la app abre correctamente
- [ ] API calls funcionan (revisar con Chrome DevTools → chrome://inspect)
- [ ] Build → Generate Signed APK generó `app-release.apk` firmado
- [ ] APK release instalado en otro dispositivo y funciona

Cuando todo esté ✓, sube el APK release a Telegram o a tu web para distribución.
