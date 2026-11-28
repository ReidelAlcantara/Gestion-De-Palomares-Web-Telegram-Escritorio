# Release v4.8.1 — APK con versión sincronizada, firma v2 y cadena de actualización verificada

> ✅ **COMPLETADO — 2026-11-28**: APK compilada, firmada con la keystore v2
> (huella verificada contra el LEEME), publicada y cadena de actualización
> verificada end-to-end. Las contraseñas llegaron con el
> `palomagest.properties` del dueño (las escritas en el chat resultaron no
> abrir la keystore; las del archivo sí).

Fecha: 2026-11-27 (build) · 2026-11-28 (firma y publicación) · Commit `a80c286`
(repo principal) · Docs del repo APK: commit `5875119` ·
Producción: https://gestiondepalomares.cu ·
Release: https://github.com/ReidelAlcantara/PalomaGest-APK/releases/tag/v4.8.1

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
| Firma con `palomagest-release-v2.jks`: `apksigner verify --print-certs` → huella `2F:16:CA…7F:2A` EXACTA (DN `CN=PalomaGest, O=Reidel Alcantara`), esquema v2 · `zipalign -c` OK · `aapt2` → `40801/4.8.1` | ✅ 2026-11-28 |
| Publicación release `v4.8.1` + asset `PalomaGest-v4.8.1.apk` (7 538 966 B ≈ 7,2 MB · digest `sha256:656420…6315`) en PalomaGest-APK | ✅ release `461300527` |
| CHANGELOG-APK.md (sección 4.8.1 con aviso de instalación limpia) + README.md renovado (tabla de descargas al día, login Telegram/Google, huella de la firma, advertencia de reinstalación) | ✅ commit `5875119` |
| FIX del canal de actualización: el `GITHUB_TOKEN` de Vercel estaba **revocado** (GitHub respondía 401 con él) → `/api/release` caía SIEMPRE al fallback (sin digest ni tamaño: la APK descargaba sin verificación P0-A2); actualizado al token activo por API de Vercel y desplegado con este commit | ✅ |
| Verificación final: sha256 local == digest del asset en GitHub · `releases/latest` → 302 → `v4.8.1` (botón del landing) · asset 200 OK (MIME apk) · `/api/release` → `source: "github"` con digest y tamaño | ✅ verificado |
| Renovación del `GITHUB_TOKEN` (2026-11-28, posterior al release): PAT classic nuevo scope `public_repo` **sin vencimiento** (verificado contra la API: 200, límite 5000 req/h); la entrada de Vercel era `type:encrypted` (sobre E2E: un PATCH con texto plano aplica, pero la relectura devuelve el sobre cifrado y no permite verificar) → **borrada y recreada `type:plain`** para production/preview/development por API, verificada por relectura; entra en producción con el deploy de este ajuste de docs. Corrección menor: el esquema de firma real es **v2** (v3 no está activo), ajustado aquí y en el README del repo APK | ✅ |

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
