# ESTADO DE DESARROLLO — PalomaGest × QvaPay

> **Documento vivo de transferencia de contexto.** Si la conversación se agota, este archivo +
> `docs/plan-qvapay-miniapps.md` contienen TODO lo necesario para continuar sin perder estado.
> Última actualización: **2026-11-08** · Autores: Reidel Alcantara Castellano (orquestador) +
> GLM 5.3 (desarrollador compañero).

---

## 1. Identidad del proyecto

| Item | Valor |
|---|---|
| Repo | `ReidelAlcantara/Gestion-De-Palomares-Web-Telegram-Escritorio` (main) |
| App | **PalomaGest** v4.2.0 → camino a v5.0 (integración QvaPay) |
| Producción | `https://gestiondepalomares.cu` (Vercel, dominio propio) |
| Base de datos | Neon, proyecto `palomagest` (`damp-bird-76745436`), rama `production` (`br-aged-flower-amyflybp`), endpoint `ep-snowy-morning-amh4b9em…` |
| Stack | Next.js 16 (App Router) + React 19 + Prisma 7 (adapter-pg, Neon) + Tailwind 4 + shadcn/Radix + Zustand + TanStack Query + Dexie (offline) + Capacitor 8 (APK) + Telegram MiniApp SDK + Cloudinary + Sentry + PWA |
| APK | GitHub Releases `ReidelAlcantara/PalomaGest-APK` (auto-update vía `/api/release`) |
| Plan maestro | `docs/plan-qvapay-miniapps.md` (v1.0, aprobado por el orquestador el 2026-11-08) |
| Convención de commits | Conventional commits en español; autor `Reidel Alcantara <reidelalcantarac@gmail.com>` + `Co-authored-by: GLM 5.3 <glm-5.3@z.ai>` |

## 2. Objetivo (resumen del encargo)

1. Insertar PalomaGest en el **marketplace de mini-apps de QvaPay** cumpliendo TODAS sus
   directrices oficiales (identidad firmada, cobros por webhook, SDK `window.QvaPay`,
   simulador, directrices de publicación).
2. **Auth**: mini-app QvaPay → SOLO QvaPay; web y APK → QvaPay (vinculación por código) +
   Google. **Eliminar la versión de escritorio** (request-code/verify-code). Telegram se
   retira progresivamente (v5.0 banner → v5.1 eliminación).
3. **Monetización**: Free 30 días; **Pro 1 qUSD/año** (= 1 USD; equivalencia CUP ~1.150 al
   cambio P2P del 7-nov-2026, revisar semanal) para pagos manuales.

## 3. Fases y estado (ver detalle en plan §7)

| Fase | Contenido | Estado |
|---|---|---|
| **F0** | Panel QvaPay: KYC, crear App (app-id/app-secret), ficha mini-app (slug `palomagest`, orígenes permitidos, scopes `profile`), callback webhook, secretos en Vercel, simulador | 🟡 **PARCIAL — bloqueada en 2FA** (ver §4) |
| **F1** | Núcleo servidor: `src/lib/qvapay.ts`, `/api/webhooks/qvapay`, CSP, migración Prisma §6, tests | ✅ **COMPLETADA** (2026-11-08, ver §5) |
| F2 | Contorno de plataforma `qvapay` (frontend: QvaPayProvider, tema, botón atrás, header) | ⬜ Pendiente |
| F3 | Auth mini-app: `POST /api/auth/qvapay`, AccountScreen solo QvaPay, vinculación de cuentas | ⬜ Pendiente |
| F4 | Monetización: `/api/license/qvapay-payment`, LicenciaScreen (payInvoice / invoice_url), Modo prueba | ⬜ Pendiente |
| F5 | Vinculación web/APK por código (`qvapay-link/start|status|confirm`, WebLoginScreen) | ⬜ Pendiente |
| F6 | Limpieza v5.0 (escritorio fuera + banner Telegram) y v5.1 (Telegram fuera) | ⬜ Pendiente |
| F7 | Pruebas integrales (unit, e2e, simulador, móvil real, offline, seguridad) | ⬜ Pendiente |
| F8 | Ficha de publicación (icono, portada 16:9, descripción) → **envío a revisión** | ⬜ Pendiente (orquestador NO envía hasta validar todo) |
| F9 | Post-lanzamiento (métricas, soporte Conversación, contabilidad) | ⬜ Pendiente |

**Regla del orquestador vigente**: hacer toda la preparación pero **NO enviar la mini-app a
revisión** hasta nueva orden.

## 4. F0 — estado detallado y bloqueo

Se intentó el login en `https://www.qvapay.com/login` por automatización (2026-11-08):

1. Email + contraseña del orquestador: **verificados correctos** (API respondió `202` y pasó
   al paso 2FA).
2. El paso 2FA ofrece dos pestañas: **PIN** (4 dígitos que QvaPay envía AL EMAIL al pulsar
   "Enviar PIN") y **OTP** (6 dígitos de app autenticadora).
3. El PIN de la cuenta (el de 4 dígitos facilitado por IM) **NO es el código 2FA**: se envió como
   `two_factor_code` y la API respondió `401` en 6 intentos. Es (probablemente) el PIN de
   confirmación de pagos dentro de la app, no el del login.

**Desbloqueo**: el orquestador debe iniciar sesión, pulsar "Enviar PIN", leer el email y
facilitar ese código de 4 dígitos (caduca pronto) — o hacer los pasos del panel él mismo
siguiendo la guía paso a paso de `docs/plan-qvapay-miniapps.md` §7-F0 (0.1–0.6).

**Pasos F0 pendientes al desbloquear** (en orden):
1. Verificar KYC aprobado (Perfil → Verificación).
2. *Mis Aplicaciones* → crear App → copiar `app-id` (UUID) y `app-secret` (se muestra UNA vez).
3. Sección *Mini-app*: slug `palomagest`, nombre `PalomaGest`, tagline "Gestión integral de
   palomares: cría, salud, capturas y finanzas", URL de entrada
   `https://gestiondepalomares.cu/?src=qvapay`, **Orígenes permitidos**
   `https://gestiondepalomares.cu`, scopes: `profile`.
4. Callback del webhook: `https://gestiondepalomares.cu/api/webhooks/qvapay` (la ruta YA
   existe y valida firmas desde F1).
5. Guardar en Vercel (env, production+preview): `QVAPAY_APP_ID`, `QVAPAY_APP_SECRET`,
   `QVAPAY_APP_UUID` (si difiere), `QVAPAY_MINIAPP_SLUG=palomagest`, y opcional
   `ADMIN_QVAPAY_UUID` (uuid del perfil QvaPay del orquestador).
6. Probar el simulador (debe cargar `gestiondepalomares.cu` sin blank — la CSP de F1 ya lo
   permite).
7. **NO enviar a revisión** (regla vigente).

## 5. F1 — lo implementado (commit de este documento)

| Archivo | Cambio |
|---|---|
| `prisma/schema.prisma` | `User.telegramId` → nullable; nuevos `User.qvaPayUuid` (unique) + `User.qvaPayUsername`; `LicenseType.QVAPAY`; modelo `QvaPayLinkCode` (tabla `qvapay_link_codes`: code único, userId auditoría, expiresAt índice, consumedAt canje atómico) |
| `prisma/migrations/20261108000000_qvapay_auth/` | SQL de lo anterior (validado en rama efímera de Neon copiada de producción: aplica limpio; rama eliminada tras la prueba) |
| `src/lib/qvapay.ts` (nuevo) | Núcleo server-only: `verifyQvaPayInitData` (algoritmo oficial exacto: sort alfabético + `\n` + `secret_key=HMAC_SHA256("QvaPayMiniApp", app-secret)` + timing-safe + app_uuid + frescura 24 h + nonce anti-replay), `createQvaPayInvoice` (POST `/v2/create_invoice` con headers `app-id`/`app-secret`, responde `transaction_uuid`), `isValidQvaPayWebhook` (HMAC-SHA256 del cuerpo CRUDO + ventana timestamp 5 min, fail-closed), `generateQvaPayLinkCode` (A-Z2-9 sin ambiguos, PRNG), constantes `PRO_LICENSE_PRICE_QUSD=1.0` y `PRO_LICENSE_DAYS=365`. Secretos leídos POR LLAMADA (testable, sin estado) |
| `src/app/api/webhooks/qvapay/route.ts` (nuevo) | Webhook de pagos: firma sobre cuerpo crudo (`request.text()`, nunca re-serializado), 401 fail-closed sin `QVAPAY_APP_SECRET`, ignora status ≠ `paid`, valida importe == 1.00 qUSD, resuelve `remote_id`→userId, **idempotencia global** por `notes='qvapay_charge:<transaction_uuid>'`, activa licencia `QVAPAY` 365 días con **herencia de extensión** (si no vence: +365 desde `expiresAt`), marca `LicenseRequest` PENDING→APPROVED, responde 2xx rápido |
| `next.config.ts` | CSP: `script-src` += `https://www.qvapay.com` (sdk-sim.js del simulador); `img-src` += `https://*.qvapay.com` (avatars); `frame-ancestors` += `https://www.qvapay.com` (iframe del simulador) |
| `src/lib/google-auth-server.ts` | `ResolvedAccount.telegramId: string | null` (consecuencia del nullable) |
| `src/app/api/notifications/process-pending/route.ts` | `hasTelegramChannel()`: cuentas QvaPay (`telegramId` null) reciben entrega in-app (SENT directo), igual que las sintéticas `email-`/`google-` |
| `src/lib/__tests__/qvapay.test.ts` (nuevo) | 22 tests: round-trip de firma, hash manipulado, app_uuid ajeno, secret ajeno, auth_date caducado, replay de nonce, user sin uuid/JSON corrupto, fail-closed sin secret, hash no-hex64, webhook válido/inválido/alterado/otro secret/timestamp fuera de ventana/ausente/malformado, códigos de vinculación (longitud, alfabeto, entropía), precio 1 qUSD |
| `src/app/api/webhooks/qvapay/route.test.ts` (nuevo) | 10 tests de la ruta: 401 sin firma válida sin tocar BD, fail-closed sin secret, activación completa (licencia QVAPAY +365 d + notas + APPROVED), herencia de extensión (+465 d si faltaban 100 d), reintento idempotente sin re-activar, FAILED ignorado, importe 9.99 no activa, usuario inexistente asume, paid sin uuid no activa |

**Verificación ejecutada**: `tsc --noEmit` ✅ · `vitest run` **214/214** ✅ (32 nuevos) ·
`eslint` ✅ · `next build` compile webpack ✅ (el type-check in-build se omitió por RAM del
sandbox; CI de GitHub lo ejecuta) · `prisma migrate deploy` contra copia de producción ✅.

**Despliegue a producción (2026-11-08, commit `a3090c0`)**: CI de GitHub verde
(typecheck+tests+build+lint) · Vercel deployment `dpl_9Ao58Y4SVfxMGT3c7y2GqbkVZZQt` READY
· migración `20261108000000_qvapay_auth` aplicada a producción (logs del build: "All
migrations have been successfully applied") · `https://gestiondepalomares.cu` responde 200
con la CSP nueva (qvapay.com en frame-ancestors/script-src/img-src) ·
`/api/webhooks/qvapay` en producción responde **401** sin firma y con firma falsa
(fail-closed verificado en vivo).

## 6. Decisiones técnicas tomadas en F1 (memoria para F2+)

1. **Idempotencia global** del webhook por `transaction_uuid` (no por usuario): el uuid de
   transacción es único en QvaPay; evita doble activación aunque el cargo llegue referenciado
   desde otra cuenta. Patrón `notes='qvapay_charge:<uuid>'` (espejo del Stars).
2. **Herencia de extensión** al renovar: base = `max(license.expiresAt, ahora)` + 365 días
   (plan §7-F4; el webhook de Telegram no lo hacía — ahí se mantiene igual para no tocar lo
   probado).
3. **`QvaPayLinkCode.userId`** añadido al modelo del plan (el plan no lo tenía): necesario
   para que `/api/auth/qvapay-link/status` sepa de QUIÉN emitir el JWT tras el canje. Sin FK
   a `users` (código efímero de 10 min; userId es auditoría).
4. **`create_invoice` solo devuelve `transaction_uuid`** (verificado en la doc oficial): el
   flujo web de F4 necesita `invoice_url` → investigar `GET /v2/transactions/:uuid` u otra vía
   cuando llegue F4 (nota en plan §5.2-B).
5. **Amount llega como string** (`"1.00"`) en el webhook: se parsea con `Number()` y compara
   con tolerancia 0.001.
6. **Timestamp del webhook es obligatorio** en nuestra validación (fail-closed anti-replay)
   aunque la doc no explicita si SIEMPRE viene — si QvaPay omitiera la cabecera en algún
   reintento, el webhook se rechazaría: vigilar en el Modo prueba (F4) y relajar solo si se
   confirma.
7. **Nonce anti-replay en memoria por instancia** (Map con poda perezosa): suficiente junto al
   `auth_date` ≤ 24 h; documentado en el código.
8. **Notificaciones**: `telegramId === null` (cuentas QvaPay) → entrega in-app (SENT directo),
   mismo tratamiento que sintéticas `email-`/`google-`.

## 7. Credenciales y seguridad (estado)

- El orquestador facilitó por IM tokens de **GitHub, Vercel y Neon** y credenciales de
  **QvaPay** (email/contraseña/PIN). **Ninguno está ni estará en el repo ni en la
  documentación** — se usan solo por variables de entorno del proceso.
- El orquestador **revocará** los tokens al finalizar (regla acordada).
- `QVAPAY_APP_SECRET` debe vivir SOLO en Vercel env (production+preview) tras F0; el
  `.env.example` ya documenta todas las variables.
- PIN de cuenta QvaPay ≠ código 2FA del login (lección de F0, §4).

## 8. Cómo continuar (checklist para un chat nuevo)

1. Clonar el repo y leer: `docs/ESTADO-DESARROLLO.md` (este archivo) + `docs/plan-qvapay-miniapps.md`.
2. Estado de fases: §3 de este documento. Próximo hito lógico: **F2** (contorno frontend
   `qvapay`) o desbloquear **F0** si el orquestador ya facilita el código 2FA o creó la App.
3. Convenciones: commits en español con co-autoría; tests con vitest (mock de BD con
   `vi.hoisted`); el acceso a QvaPay SIEMPRE por `src/lib/qvapay.ts`.
4. Producción: push a `main` despliega en Vercel y aplica `prisma migrate deploy`
   (`vercel-build`). CI: typecheck+tests+build+lint en cada push.
5. Regla vigente: **NO enviar la mini-app a revisión** hasta orden expresa del orquestador.

## 9. Registro de sesiones

| Fecha | Sesión | Resultado |
|---|---|---|
| 2026-11-08 | 1 | Mapeo completo del repo + verificación de infra con tokens + investigación directrices QvaPay + plan maestro v1.0 + README + `.env.example` (commit `61ceaaa`) |
| 2026-11-08 | 2 | F0 intentada (bloqueada en 2FA, §4) · **F1 completada y DESPLEGADA a producción** (núcleo, webhook, CSP, migración aplicada, 32 tests, CI verde, verificación en vivo del 401 fail-closed) + este documento de estado |
