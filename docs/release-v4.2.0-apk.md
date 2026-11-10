# Release v4.2.0 — Login Google+Telegram, fix flujo Google y auditoría

> ✅ **COMPLETADO — 2026-09-07**: web desplegada, APK compilada/firmada
> (misma keystore, certificado `4827cbda…72`) y publicada.
> Release: https://github.com/ReidelAlcantara/PalomaGest-APK/releases/tag/v4.2.0

Fecha: 2026-09-07 · Commit `7025df7` (80 archivos, +2257/−997) ·
Producción: https://gestiondepalomares.cu

## ⚠️ PASO MANUAL ÚNICO (Google Cloud Console, una sola vez)

El nuevo flujo Google (ux_mode redirect) exige registrar la URL del
callback como **Authorized redirect URI** del OAuth Client
(Consola → APIs & Services → Credentials → tu OAuth client):

```
https://gestiondepalomares.cu/api/auth/google/callback
```

Sin ella, Google rechaza el flujo con `redirect_uri_mismatch` justo
después de elegir la cuenta (ver `docs/google-auth-setup.md`).
Los orígenes JavaScript ya registrados no cambian.

## Qué se hizo

| Pieza | Estado |
|---|---|
| Auditoría 3 capas (API/sync/UI) con informe completo | ✅ `docs/auditoria-v4.2.0.md` |
| Email login/registro ELIMINADO (UI + rutas API + rate limits muertos) | ✅ `WebLoginScreen`/`AccountScreen` solo Google+Telegram |
| Google: `ux_mode redirect` + `/api/auth/google/callback` (CSRF doble submit, token en `#fragment`, 303) | ✅ +6 tests |
| Retorno de sesión a la APK por deep link `palomagest://auth` (intent-filter + `appUrlOpen`) | ✅ |
| Fixes: crítico upload, outbox vs 'anon', 5xx encola, catálogo enum↔corta, calendario UTC, tumbas, 3 pichones, puntos, session tv, initData frescura, webhook idempotente (migración `license_notes`), ownership, beforeInteractive, build-mobile guard… | ✅ ver auditoría |
| tsc 0 errores · ESLint 0 · **182/182 tests** (+24 regresión) | ✅ |
| Deploy Vercel (`/api/version` → 4.2.0, migración aplicada) | ✅ verificado |
| `mobile:sync` + `assembleRelease` (JDK 21, firma continua) | ✅ BUILD SUCCESSFUL 33s |
| `apksigner` (4827cbda…72 = actualiza sin desinstalar) · `aapt2` (40200/4.2.0) · deep link en el manifest compilado | ✅ |
| CHANGELOG-APK + release v4.2.0 + asset 5.7 MB | ✅ |
| `/api/release` → 4.2.0 + descarga del asset 200 OK (bytes exactos) | ✅ |

## Notas de entorno (ya documentadas en v4.1.0)

- JDK Temurin 21 en `/home/z/jdk` (la JVM del sistema es JRE).
- SDK en `/home/z/android-sdk`.
- **2026-11-10 (P0-C1, auditoría)**: la keystore que firmó v4.2.0 quedó
  expuesta en el historial de git y se trató como COMPROMETIDA. Se purgó
  el historial (filter-repo) y se generó una keystore NUEVA
  (`palomagest-release-v2.jks`, RSA-4096, alias `palomagest`, huella
  SHA-256 `2F:16:CA:7B:…:7F:2A`) que vive FUERA del repo (copia segura
  personal + `android/palomagest.properties` local, ver plantilla
  `android/palomagest.properties.example`). La próxima APK firmada con
  ella se instala como aplicación nueva (desinstalar la anterior).
  El método antiguo «restaurar con `git show 3ea04cc:…`» YA NO EXISTE.
- ESLint local ahora == CI (artefactos Android ignorados).
