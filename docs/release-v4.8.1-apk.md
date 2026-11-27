# Release v4.8.1 — APK con versión sincronizada, firma v2 y cadena de actualización verificada

> ⏳ **EN CURSO — firma pendiente**: la APK está compilada y verificada sin
> firma; falta únicamente `android/palomagest.properties` (contraseñas de la
> keystore v2, en poder del dueño) para firmar, publicar el release y cerrar
> este documento. El script
> `scripts/sign-and-publish-apk-v4.8.1.sh` (entorno del asistente) ejecuta el
> resto del flujo de un tirón.

Fecha: 2026-11-27 · Commit `a80c286` (repo principal) ·
Producción: https://gestiondepalomares.cu

## Contexto

La última APK publicada era la **4.2.0** (2026-09-07). Desde entonces la
web/mini-apps avanzaron hasta **4.8.1** sin releases de APK. Este release
sincroniza la APK con la plataforma y es **la primera APK firmada con la
keystore v2** (rotada en la sesión 14 tras la purga del historial).

## Qué se hizo

| Pieza | Estado |
|---|---|
| `versionCode 40801` / `versionName "4.8.1"` en `android/app/build.gradle` | ✅ commit `a80c286` |
| FIX build móvil: la página pública `/p/[token]` (server component con BD, v4.4.0) rompía `output:'export'` — excluida del export estático en `scripts/build-mobile.mjs` (patrón existente api/__tests__; en la APK nunca se navega a `/p/`: los enlaces compartidos son URLs absolutas al dominio web) | ✅ commit `a80c286` |
| Entorno de compilación re-creado en el sandbox: JDK Temurin 21 + cmdline-tools + `platforms;android-36` + `build-tools;36.0.0` | ✅ |
| Build estático móvil con las 4 variables públicas de producción horneadas (`APP_URL`, `GOOGLE_CLIENT_ID`, `SENTRY_DSN`, `STATSIG` — valores exactos de Vercel) | ✅ out/ 6.9 MB |
| `npx cap sync android` (2 plugins: app + haptics) | ✅ |
| `./gradlew assembleRelease` — 204 tareas, compila completo; solo falla (por diseño) en `packageRelease` sin `storeFile` | ✅ pipeline validado |
| vitest **646/646** · tsc 0 errores · eslint 0 errores | ✅ |
| Verificación cadena de actualización: `/api/release` en producción ya anuncia v4.8.1 (fallback con patrón de asset) · GitHub devuelve `digest: sha256:…` en los assets · allowlist del ApkUpdaterPlugin incluye `github.com` + redirecciones + `gestiondepalomares.cu` · botón del landing apunta a `releases/latest` (2 usos) | ✅ |
| Firma con `palomagest-release-v2.jks` (huella `2F:16:CA…7F:2A`) | ⏳ pendiente de contraseñas |
| Publicación release `v4.8.1` + asset `PalomaGest-v4.8.1.apk` en PalomaGest-APK | ⏳ tras la firma |
| CHANGELOG-APK.md + README.md del repo de releases | ⏳ junto al release |
| Verificación final `/api/release` → `source: "github"` con digest | ⏳ junto al release |

## Impacto para los usuarios de la APK

- **Instalación nueva obligatoria** (cambio de firma): desinstalar la 4.2.0 o
  anterior e instalar la 4.8.1. Los datos viven en la nube; al iniciar sesión
  con la misma cuenta (Telegram o Google) el palomar aparece completo.
- Tras instalar la 4.8.1, las **actualizaciones futuras** vuelven a ser
  directas (misma firma v2) vía el diálogo in-app.

## Notas de entorno (para futuras compilaciones)

- JDK Temurin 21 en `/home/z/jdk` (la JVM del sistema sigue siendo JRE sin
  `javac`); SDK en `/home/z/android-sdk`; `android/local.properties` con
  `sdk.dir` (gitignored).
- La keystore v2 vive en `android/palomagest-release-v2.jks` durante el build
  (gitignored: `*.jks`) y sus contraseñas en `android/palomagest.properties`
  (gitignored) — plantilla `palomagest.properties.example`.
- Build estático: `NEXT_PUBLIC_APP_URL=https://gestiondepalomares.cu` +
  `NEXT_PUBLIC_GOOGLE_CLIENT_ID` + `NEXT_PUBLIC_SENTRY_DSN` +
  `NEXT_PUBLIC_STATSIG_CLIENT_KEY` (valores de producción, leídos por API de
  Vercel con el token del dueño).
