# Fase 1 — Pasos manuales del propietario

Fecha: 2026-09-04 · Estado del código: **completado y desplegado** (commit `f4d8451`, deployment `dpl_7GJbhun8J6qhCxtGxiU4Sd881qKJ`)

Esta fase incluyó: actualización de dependencias (40→27 vulnerabilidades, runtime parcheables resueltas), keystore fuera del repo, headers de seguridad (CSP/HSTS/nosniff), suite de tests de autorización (24 tests), CI con GitHub Actions y workflow de backup semanal de Neon.

Lo siguiente **solo puedes hacerlo tú** (requiere acceso a consolas externas):

---

## 1. Secret para el backup automático de Neon (5 min) — IMPORTANTE

El workflow `.github/workflows/neon-backup.yml` ya está creado y correrá cada domingo 03:00 UTC, pero necesita el secret:

1. GitHub → `ReidelAlcantara/Gestion-De-Palomares-Web-Telegram-Escritorio`
2. Settings → Secrets and variables → Actions → **New repository secret**
3. Name: `NEON_DATABASE_URL`
4. Value: la DATABASE_URL de Vercel (la de Neon, `postgresql://neondb_owner:...neon.tech/neondb?sslmode=require`)

Puedes probarlo inmediatamente: pestaña **Actions → Neon Backup (semanal) → Run workflow**. El backup quedará como artifact descargable con retención de 90 días.

## 2. Custodia de la keystore de Android (10 min) — CRÍTICO

La keystore de firma salió del repositorio (hallazgo A3 de la auditoría). El backup está en **`download/keystore-backup/`** de esta sesión:

- `palomagest-release.jks` — la keystore de firma
- `palomagest.properties` — alias y contraseñas

**Acción**: descarga esa carpeta y guárdala en un lugar seguro (no en el repo, no en correo). Sin ella no podrás firmar futuras APKs que instalen sobre la app existente. Tras guardarla, bórrala de `download/`.

Para firmar futuras APKs: coloca ambos ficheros en `android/` antes de `./gradlew assembleRelease` (build.gradle los detecta automáticamente).

> Nota: los ficheros siguen en el historial git del repo (versiones anteriores). La keystore está protegida por contraseña, pero considera la contraseña como el único secreto real. Si algún día quieres rotarla por completo, los usuarios tendrían que desinstalar y reinstalar la APK (Android no permite actualizar con otra firma).

## 3. BotFather: actualizar la URL de la MiniApp (5 min)

Para que el bot de Telegram use el dominio propio:

1. Abre **@BotFather** en Telegram
2. `/mybots` → tu bot → **Bot Settings → Menu Button** → cambia la URL a `https://gestiondepalomares.cu`
3. (Opcional, branding) `/mybots` → Bot Settings → **Photo** y **Description**
4. Si usas MiniApp registrado vía `/newapp`, también actualiza su URL

## 4. Rotación de credenciales (15 min) — circularon por chat

- **GitHub**: crea un fine-grained token nuevo (Settings → Developer settings → Fine-grained tokens) y revoca el actual
- **Vercel**: Settings → Tokens → crear nuevo y revocar el actual
- **Neon**: rotar la clave de la BD (Neon dashboard → el proyecto → Reset password) y actualizar `DATABASE_URL` en Vercel
- Tras rotar Neon: actualizar también el secret `NEON_DATABASE_URL` del punto 1

## 5. (Opcional) Actualizar el secret del cron de notificaciones

El workflow de notificaciones sigue funcionando con el alias `*.vercel.app`. Si quieres que use el dominio canónico: Actions secret `APP_URL` → `https://gestiondepalomares.cu`. No es urgente.

---

### Estado de las vulnerabilidades tras Fase 1

| Ítem | Estado |
|------|--------|
| `next`, `js-cookie`, `sharp` y demás runtime parcheables | ✅ Resueltas |
| `@telegram-apps/sdk-react` 3.x (ReDoS valibot) | ⚠️ Aceptada: sin parche en 3.x, el "fix" sugerido es un downgrade que rompe la MiniApp; la entrada afectada solo procesa initData firmado por Telegram. Revisar cuando salga versión parcheada |
| `prisma` 6.x (CLI) | ⚠️ Aceptada: solo ejecuta en build-time, sin versión estable parcheada |
| Resto (27) | Dev-only (vitest, vite, toolchain) — sin exposición en producción |

---

## 6. Matriz de prueba manual — App Links verificados (B4, v4.12.0) — tras la release APK de B5

El flujo App Link (`https://gestiondepalomares.cu/auth/complete?code=…&nonce=…`) se
activa de verdad con la APK que incluya el `intent-filter autoVerify` (release de B5).
El CI cubre el lado web (assetlinks servido, link-code, canje); **esto solo se
puede verificar en un dispositivo Android real**:

| # | Escenario | Comando/paso | Resultado esperado |
|---|-----------|--------------|--------------------|
| 1 | Verificación de dominio por Android | `adb shell pm get-app-links com.ada.palomagest.com` | `gestiondepalomares.cu` listado como `verified` (tras ~1 min de conexión a internet desde el dispositivo) |
| 2 | assetlinks servido por el origen | `curl -s https://gestiondepalomares.cu/.well-known/assetlinks.json` | JSON 200 con la huella `2F:16:CA:…:7F:2A` y package `com.ada.palomagest.com` |
| 3 | Login APK WebView (Google redirect) | En la APK: cerrar sesión → «Continuar con Google» | La app vuelve del navegador/webview SIN quedarse colgada y la sesión queda activa (canje invisible) |
| 4 | Login en navegador del sistema | Abrir la web en Chrome/Edge Android → login Google → observar la URL de retorno | La barra muestra `gestiondepalomares.cu/auth/complete?code=…` UN instante y Android salta a la app (o muestra la página «Abriendo PalomaGest» si la app no está instalada) |
| 5 | PWA instalada | Login Google dentro de la PWA instalada | Flujo web normal por cookie (el App Link NO interfiere: sin UA «; wv», la sesión es web) |
| 6 | APK vieja (sin intent-filter) instalada | Repetir el login con la APK v4.11.0 | Retorno por el deep link legacy `palomagest://auth` (fallback conservado 2 versiones) |

Si (1) no muestra `verified`: reinstalar la APK, esperar el ciclo de verificación de
Android (reinicio o ~1 min de uso) y verificar que el dominio responde assetlinks
sin redirects (paso 2). La verificación es de Android contra el origen — no de la
APK contra el origen.
