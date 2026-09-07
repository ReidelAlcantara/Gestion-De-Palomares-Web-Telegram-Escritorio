# Auditoría Exhaustiva v4.2.0 — Hallazgos y Resolución

> Auditoría realizada el 2026-09-07 sobre v4.1.0 (commit `7412186`) por
> tres pases paralelos: (1) rutas API (67 archivos), (2) motor de sync
> offline + pantallas, (3) UI/providers/config. Cada hallazgo fue
> verificado contra el código antes de clasificarse.
>
> **Resultado**: 1 crítico + 8 altos + ~20 medios/bajos detectados.
> Los críticos, altos y los medios de bajo riesgo quedan **corregidos
> en v4.2.0**; el resto se documenta abajo con su contexto y la vía
> de solución recomendada.

## Resumen ejecutivo

| Severidad | Detectados | Corregidos en v4.2.0 | Documentados (pendientes) |
|---|---|---|---|
| Crítico | 2 | 2 | 0 |
| Alto | 9 | 9 | 0 |
| Medio | ~14 | 9 | ~5 |
| Bajo | ~25 | 14 | ~11 |

La seguridad perimetral (auth, rate limiting, webhook fail-closed,
cron fail-closed, filtrado por userId) estaba **bien implementada de
forma consistente**. Los problemas reales estaban en las costuras
REST↔sync (paridad de tumbas/enum/ownership de segundo nivel), en la
cadena 401→wipe del outbox offline y en la detección de plataforma de
Telegram en carga fría.

---

## CORREGIDOS EN v4.2.0

### 🔴 Críticos

| # | Hallazgo | Fix |
|---|---|---|
| C1 | `DELETE /api/upload`: cualquier usuario autenticado podía destruir imágenes de OTROS usuarios (solo validaba el prefijo común `palomagest` de Cloudinary) | Subida a carpeta por usuario `palomagest/<userId>/` y DELETE restringido a esa carpeta. Las imágenes legacy quedan no-borrables por API (huérfanas en Cloudinary: coste menor frente a la integridad) |
| C-1 (sync) | JWT expirado (401) → `clearWebSession` borra localStorage → el próximo `fullSync` (≤5 min) resuelve userKey `'anon'` → **wipe del outbox**: todo el trabajo offline acumulado se perdía antes del re-login | `fullSync` trata `'anon'` como "sin sesión" (skip total, sin wipe). El outbox sobrevive hasta el re-login. Invariante "401 no purga el outbox" ahora real de extremo a extremo + test de regresión |

### 🟠 Altos

| # | Hallazgo | Fix |
|---|---|---|
| A1 | El pull devolvía `listType` como enum de Prisma (`PIGEON_COLORS`) y el cliente filtra por clave corta (`colors`) → **la Fase C1 (catálogos offline) quedaba muerta tras el primer pull** (los dropdowns caían siempre al fallback REST/localStorage) | Normalización en la frontera: `src/lib/catalog-lists.ts` (mapa compartido); pull y push devuelven claves cortas; el cliente además matchea ambos dominios y deduplica. + tests |
| A2 | `GET /api/treatments` y `GET /api/treatments/[id]` no filtraban `deletedAt` → los tratamientos borrados offline (tumbas del sync) **reaparecían** en las vistas online y volvían a colarse en el espejo | `deletedAt: null` en las listas y guard en los detalles (404) |
| A3 | Ídem para reproducciones (`GET /api/breedings` y detalle) | `deletedAt: null` + guard |
| A4 | `POST /api/breedings/[id]/register-chick` validaba solo el lote actual (no el acumulado) → **pichones ilimitados por REST** (el camino offline ya limitaba a 3) | Conteo acumulado de pichones (`birthBreedingId`) dentro de la validación |
| A5 | Re-subir resultados de una competición **re-otorgaba los puntos** (100/60/40) a los mismos usuarios tantas veces como se re-subiera; ídem `rankings/award` en cada llamada del admin | Compensación de puntos previos en la misma transacción (results) + guard de idempotencia por período (award: 409 si ya premiado) |
| A-1 (sync) | `buildTreatmentCalendar` calculaba los límites del mes en TZ local; el servidor en UTC → **el calendario offline mostraba días distintos** (perdía/ganaba días de frontera; un tratamiento del día 1 desaparecía en Cuba) | Límites con `Date.UTC` + recorrido con `getUTCDate`. Test con `TZ=America/Havana` fijado |
| A-2 (sync) | El pull reemplaza la fila completa del tratamiento (sin pacientes) → **el detalle offline mostraba "0 pacientes"** tras cualquier cambio server-side (la Fase C3 se degradaba en su escenario objetivo) | Merge en `applyPullBatch`/`applyServerRecord`: las claves del server mandan, el enriquecimiento local (`pigeons`/`pigeonIds`/`pigeonCount`) se conserva + test |
| A-3 (sync) | `syncMutate`: un **5xx transitorio (cold start de Vercel) revertía la mutación y NO encolaba** — la acción se perdía para siempre | Clasificación: 401/429/5xx → encolar (transitorio); solo 4xx de validación revierte + tests |
| A1 (UI) | `telegram-web-app.js` se inyectaba `afterInteractive` → en la carga fría de la MiniApp el snapshot de TelegramProvider cacheaba `platform: 'browser'`: **ready()/expand() nunca se ejecutaban** (loader persistente de Telegram) y la MiniApp mostraba la barra web flotante en vez del drawer | Script `beforeInteractive` en el root layout (práctica oficial de Telegram para MiniApps) |

### 🟡 Medios corregidos

| # | Hallazgo | Fix |
|---|---|---|
| M1 | `DELETE /api/treatments/[id]/pigeons` no tocaba `updatedAt` → la baja por REST nunca viajaba en el pull delta a otros dispositivos; sin guard `isAllLoft` | Paridad con la op sync: guard + touch de `updatedAt` |
| M2 | `/api/configurable-lists`: faltaba `frequencies` en el mapa (400 "tipo inválido") y doble `decodeURIComponent` en el DELETE (500 con `%`) | Mapa compartido único + decode único |
| M3 | `/api/auth/desktop/session` no validaba `tokenVersion` → **JWT revocados seguían restaurando sesión** | `extractUserId` (valida firma+exp+tv, con su cache) |
| M4 | `/api/auth/telegram`: initData sin chequeo de frescura (`auth_date` — ventana de replay indefinida), comparación no timing-safe, logs con PII | Validación oficial `validate(…, {expiresIn: 86400})` (la misma de `extractUserId`) + rate limit + logs sin PII |
| M6 | Referencias cross-usuario sin ownership: `motherId`/`fatherId` (palomas POST/PUT), hembra corredora (breedings POST), `pigeonId` (market POST), IDs relacionales del import | Verificación de propiedad en cada punto; el import anula los IDs de relación |
| M8 | Notificaciones de cuentas email/Google marcadas `FAILED` para siempre (telegramId sintético) | Detección de IDs sintéticos → se marcan `SENT` (entrega in-app) sin llamar a Telegram |
| M-2a/M-2b | Catálogo: duplicados en el espejo (onboarding + seed solapados; pull devuelve fila existente con otro id) | Dedupe de valores en `getCatalogValues` + en `applyServerRecord`; el wizard no encola valores ya cubiertos por el seed |
| M-3 | Ítem de catálogo con delete pendiente "revivía" con el pull replace | El replace excluye los ítems con op delete pendiente + test |
| M-6 | `points:{user}` persistía en IndexedDB tras logout (datos de la cuenta A en el equipo) | `clearUserScopedGlobalCache()` en logout |
| M2 (UI) | Claim público falso "End-to-End Encrypted" (splash + landing) | Textos reales ("Cifrado en Tránsito (TLS)" / "Sesiones Revocables · TLS") |
| M3 (UI) | Flags de onboarding globales al dispositivo (equipo compartido: la 2ª cuenta saltaba el paso 2) | Flags por `userId` (`flow.ts`) + limpieza total en logout + tests |
| M7 (sync) | Stale closure en la subida de imagen del mercado (lo tecleado durante la subida se perdía) | Updater funcional `setMarketForm(prev => …)` |
| M8 (sync) | Búsqueda de tratamientos: un GET por tecla, respuestas fuera de orden | Debounce de 350 ms |
| M4 (UI) | (equivale a M3 server) bootstrap de sesión validaba firma/exp pero no revocación | ver M3 |

### 🔵 Bajos corregidos

- `WebLoginScreen`: versión hardcodeada v3.5.0 → `APP_VERSION` real (M1 UI).
- `tipsCompleted || true` (siempre true) en el login por código (B1).
- Dashboard: 2 requests API muertas por carga (`breedings?limit=3`, `treatments?limit=3` jamás usadas) (M5).
- Shortcuts PWA `?screen=` del manifest nunca leídos → soportados en SplashScreen (M6).
- `isNewerVersion` de UpdateDialog sin strip del prefijo `v` (B7).
- `URL.createObjectURL` sin revoke en LoftSetupScreen (B6).
- Punto rojo de notificaciones encendido con cualquier notificación (no solo no leídas) (B5).
- `build-mobile.mjs`: sin señales SIGINT/SIGTERM ni guard de restos → un build interrumpido dejaba `src/app/api` movida y el **siguiente deploy web salía SIN backend** (A2 UI). Ahora restaura en señales/excepciones y al arrancar.
- Webhook Telegram: firma timing-safe, `licenseKey` con PRNG criptográfico, sin volcado del update en logs (B3a/b/d).
- **Idempotencia de pagos Stars** (B3c): reintento del webhook re-extendía +1 año; el charge id queda registrado (migración `20260907120000_license_notes`, columna `licenses.notes`).
- `/api/license/approve` y `/api/admin/stats` solo reconocían admin por telegramId → `isAdminUser` (email también) (B1).
- `/api/license/stars-payment` sin rate limit (B2) → 5/15 min.
- `request-code`: entrega del código verificada (respuesta del bot revisada; antes "success" aunque el mensaje nunca llegara) (B4).
- `verify-code`: canje del código atómico (`updateMany` condicional) (B5).
- `GET /api/notifications`: `limit` sanitizado (NaN/negativos) (B6).
- Dashboard stats: contadores sin `deletedAt` (B7) + rankings globales sin `deletedAt` (B8).
- `PUT /api/pigeons/[id]`: `sex` validado contra el enum (B12).
- `PUT /api/breedings/[id]`: `secondEggDate: null` limpia la eclosión esperada (B11).
- `/api/settings/reset` en una transacción (antes: fallo intermedio = reset parcial) (B15).
- `/api/settings/export`: `appVersion` hardcodeado '2.0.0' → versión real (B16).
- `AndroidManifest`: `allowBackup="false"` (el JWT de localStorage podía acabar en backups de Android) (B10).
- ESLint local == CI (ignora artefactos de build de Android).

---

## PENDIENTES (documentados, con impacto acotado)

| # | Hallazgo | Por qué se difiere | Vía recomendada |
|---|---|---|---|
| M-4 (API) | Paginación del pull `updatedAt > cursor` + `take 500` puede saltar registros que comparten la marca temporal del límite (>500 filas en el mismo ms, p. ej. imports masivos) | Probabilidad baja (requiere >500 filas con idéntico ms); el cliente deduplica por id en el upsert | Cursor compuesto `(updatedAt, id)` o `gte` + dedupe cliente |
| M-5 (API) | Carrera del cursor vacío: cursor = hora de respuesta, no de la query | Ventana de milisegundos; autocorregible en la próxima modificación | Cursor = `max(updatedAt)` consultado, no `new Date()` |
| M-1 (sync) | El mecanismo de "época" de sync está muerto (nada incrementa `epoch`; el reset borra la fila) | El wipe real llega por cambio de userKey (el reset borra el usuario) | Si algún día se implementa "reset sin borrar usuario", incrementar `epoch` ahí |
| B-13 (API) | Paridad menor `pigeons.update`: el push no recalcula `colorEditableAt`/`sexEditableAt` ni escribe historial UPDATED (el REST sí) | Reglas de locks complejas; divergencia menor y autocorregible | Recalcular locks en `applyPigeonOp` |
| B-19 (API) | `register-chick` fuerza `state: CHICKS_BORN` saltando la máquina de estados; el camino offline no cambia el estado | Semántica de producto a decidir | Unificar en `applyPigeonOp`/REST |
| B-14 (API) | `?limit=` sin soporte real en treatments/breedings/captures (el Dashboard trae datasets completos y trocea) | Optimización; funciona | `take` server-side |
| B-17 (API) | `monthly-snapshot`: N×8 queries por usuario sin `deletedAt`, riesgo de timeout al crecer la base | Cron mensual a la 01:00 UTC (ventana holgada) | Reescribir con `groupBy` |
| B-9 (sync) | `global-cache` sin validación de shape (`row.value as T`) ni evicción de entradas expiradas | Claves acotadas; corrupción solo si cambia el shape entre versiones | Guard de shape en `readGlobalCache` |
| B-3 (UI) | Listener de `@capacitor/app` no cancelable en unmount | Root layout: el unmount no ocurre en producción | `removeListener` en cleanup |
| M-5 (API, verificado NO bug) | `vercel.json` cron diario 12:00 UTC vs "cada 15 min" documentado | **El 15-min REAL lo corre GitHub Actions** (`notifications-cron.yml`, `*/15 * * * *`); el de Vercel es respaldo (Hobby = 1 cron/día) | — |
| B-9 (API) | `GET /api/market` expone `telegramId` del vendedor | Parece intencional (contacto del vendedor) | Decisión de producto |

## Verificado sin problemas (resumen)

- Autenticación de todas las rutas de datos (`extractUserId`), sin rutas abiertas.
- Webhook Telegram fail-closed; crons con `CRON_SECRET` obligatorio.
- `/api/sync/push`: whitelists anti mass-assignment, verificación de
  propiedad por op, idempotencia por `clientOpId` (incl. replay
  cross-user), MAX_OPS 200.
- `buildTreatmentCalendar` vs ruta REST: fórmulas idénticas (salvo el
  TZ corregido ahora); paridad `applyProfileOp`/`applyCatalogOp` con
  sus equivalentes REST.
- CSP: cubre todo lo que la app usa; `form-action 'self'` no bloquea
  el nuevo flujo Google redirect (el POST vive en la página de Google).
- Capacitor config, versionado consistente, UpdateDialog, navegación,
  store Zustand, sin secretos en cliente.
