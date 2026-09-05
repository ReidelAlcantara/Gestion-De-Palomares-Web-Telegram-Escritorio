# Autenticación con Google — Guía de Activación

> **Estado**: infraestructura desplegada y **dormante**. Todo el código
> (endpoint, botón, migración, CSP) está en producción, pero no se
> muestra ni acepta Google hasta que se configuren las credenciales.
> Este documento es el paso a paso para activarla.

## Qué ya está hecho (v3.9.x, sin bump de versión)

| Pieza | Archivo | Estado |
|-------|---------|--------|
| Schema | `EmailAccount.passwordHash` opcional + `googleId @unique` | Migración `20260906200000_google_auth` aplicada a Neon |
| Endpoint | `src/app/api/auth/google/route.ts` | Activo, devuelve `503 configured:false` sin credenciales |
| Verificación | tokeninfo de Google (firma + `aud`/`iss`/`email_verified`) | Server-side, siempre |
| Resolución de cuenta | googleId → login · email existente → linking · email nuevo → creación | Con race-safety |
| Botón UI | `src/components/screens/auth/GoogleSignInButton.tsx` | Oculto sin `NEXT_PUBLIC_GOOGLE_CLIENT_ID` |
| Guard | login email rechaza cuentas solo-Google con mensaje claro | — |
| CSP | `accounts.google.com` en script/frame/connect + `lh3.googleusercontent.com` en img | `next.config.ts` |
| Rate limit | 10 intentos / 15 min / IP (`checkGoogleLoginRateLimit`) | — |
| Tests | `src/lib/__tests__/google-auth.test.ts` (verificación + linking/creación) | — |

## Pasos para activar

### 1. Crear credenciales en Google Cloud Console

1. Entra a https://console.cloud.google.com (cuenta Google del proyecto).
2. Crea (o elige) un proyecto, p. ej. `PalomaGest`.
3. **APIs & Services → OAuth consent screen**:
   - User Type: **External**
   - App name: `PalomaGest`, support email, dominio `gestiondepalomares.cu`
   - Scopes: no añadir ninguno (el botón de login solo usa el perfil
     básico: `openid email profile`, implícito en GIS)
   - Añade los correos de prueba mientras la pantalla esté en fase
     "Testing"; publícala (**Publish App**) cuando esté lista para todos
     (Google puede pedir verificación del dominio si se piden scopes
     sensibles — con solo login básico normalmente no hace falta).
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**
   - **Authorized JavaScript origins**:
     - `https://gestiondepalomares.cu` (web/PWA — imprescindible)
     - `https://localhost` (la APK: el WebView de Capacitor sirve la app
       estática con este origen, ver nota APK abajo)
   - No necesita redirect URIs (GIS con ID token no usa redirect).
5. Copia el **Client ID** (`xxxxx.apps.googleusercontent.com`).
   **El Client ID no es secreto** (viaja en el HTML); el client secret
   no se usa en este flujo.

### 2. Configurar las variables de entorno en Vercel

```
GOOGLE_CLIENT_ID=xxxxx.apps.googleusercontent.com          (server)
NEXT_PUBLIC_GOOGLE_CLIENT_ID=xxxxx.apps.googleusercontent.com (client)
```

Proyecto Vercel `gestion-de-palomares-web-telegram-escritorio` →
Settings → Environment Variables (Production). El push de la variable
redeploya automáticamente: el botón aparece en el login tras el deploy.

> El endpoint exige `GOOGLE_CLIENT_ID` (verificación de `aud`) y el
> botón exige `NEXT_PUBLIC_GOOGLE_CLIENT_ID`. Ambas deben coincidir.

### 3. Versión y APK

- Al activarse, hacer release **v3.10.0** (web + APK) siguiendo
  `docs/release-v3.7.0-apk.md`: bump de `APP_VERSION` en
  `version.ts`/`ConfiguracionScreen`/`build.gradle` (31000)/
  `package.json`+lockfile, changelog, deploy, build APK, release.
- **Nota APK**: la APK carga la app estática desde el WebView con
  origen `https://localhost` (androidScheme https de Capacitor). Ese
  origen debe estar en *Authorized JavaScript origins* del OAuth Client
  (paso 1.4). Es práctica habitual en apps Capacitor y no debilita la
  seguridad: el `aud` sigue siendo nuestro Client ID y la verificación
  del token es server-side en nuestro backend.
- En dispositivos **sin Google Play Services** el botón GIS no
  funcionará (limitación de Google). Los usuarios de APK en esos
  equipos conservan login por Telegram/email. Si se convierte en
  problema real, la vía robusta es el plugin nativo
  `@codetrix-studio/capacitor-google-auth` (requiere registrar el
  SHA-1 del keystore de firma en el OAuth Client — ya conocido:
  `48:27:cb:da:41:d0:3b:91:e7:71:11:39:e6:ed:c3:d7:46:37:f6:bc`).

### 4. Telegram MiniApp

Sin impacto: la MiniApp autentica por `initData` de Telegram y nunca
muestra `WebLoginScreen`. (El popup de Google no funcionaría dentro
del WebView de Telegram; por eso no se ofrece ahí.)

## Cómo funciona (resumen técnico)

1. El usuario pulsa el botón oficial GIS → Google emite un **ID token**
   (JWT firmado por Google, ~1 h de vida).
2. El cliente lo POSTea a `/api/auth/google { credential }`.
3. El servidor:
   - pide a `https://oauth2.googleapis.com/tokeninfo?id_token=…` que
     valide **firma y expiración** (verificación criptográfica
     server-side, cero dependencias nuevas);
   - valida **`aud === GOOGLE_CLIENT_ID`** (evita tokens de otras
     apps), `iss` y **`email_verified`** (sin email verificado no hay
     linking, para no secuestrar cuentas);
   - resuelve la cuenta:
     - `googleId` ya vinculado → login;
     - email ya registrado con contraseña → **linking** (conserva la
       contraseña: ambos métodos quedan operativos);
     - email nuevo → crea `User` (`telegramId: google-{sub}`) +
       `EmailAccount` (`provider: "google"`, sin contraseña) en
       transacción;
   - emite el mismo JWT de sesión de 30 días
     (`{ userId, email, tv }`) que usan email/Telegram → **todo el
     resto de la app (apiFetch, offline-sync, revocación,
     extractUserId) funciona sin cambios**.

## Decisiones de diseño

- **EmailAccount como tabla de cuentas**, no una nueva tabla Google:
  `provider` + `googleId` ya existían en el schema desde su diseño.
  Un usuario = una cuenta, con 0..2 métodos de acceso.
- **`sub` de Google como identidad** (no el email): el `sub` es estable
  de por vida; el email puede cambiar en el lado de Google (se refresca
  en login si cambia y no colisiona).
- **Cero dependencias nuevas**: la verificación usa el endpoint público
  tokeninfo en lugar de `google-auth-library`/`jose`. Login es una
  operación de baja frecuencia; el rate limit de la ruta protege la
  cuota. (Si algún día se quiere verificación local con JWKS, migrar a
  `jose` es un cambio puntual de `verifyGoogleIdToken`.)
- **Dormante por diseño**: sin env vars no hay botón (el build no
  incrusta client ID) ni autenticación posible (503). Activación sin
  deploy de código nuevo: solo env vars.
- **No se bump-eó versión al desplegar la infraestructura**: el APK
  auto-actualizador ofrecería descargar un APK inexistente. El bump a
  v3.10.0 se hace junto a la activación y su APK.

## Cuentas de solo-Google

- No tienen `passwordHash`: el login por email responde
  *"Esta cuenta se creó con Google. Usa el botón 'Continuar con Google'"*.
- Si más adelante se quiere permitirles definir contraseña, añadir
  flujo "establecer contraseña" es un endpoint pequeño (requiere JWT
  válido de la sesión; no se envía email de verificación porque el
  email ya está verificado por Google).
