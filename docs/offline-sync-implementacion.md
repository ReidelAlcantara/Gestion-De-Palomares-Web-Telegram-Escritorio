# Implementación del sync offline bidireccional (v3.8.0)

Fecha: 2026-09-06 · Análisis de diseño: `docs/offline-sync-analisis.md`.

## Qué se implementó

### 1. Esquema (migración `20260906120000_offline_sync`, aplicada a Neon)

- `deletedAt` (soft delete) en `pigeons`, `breedings`, `captures`, `treatments`,
  `transactions` + índice compuesto `(userId, updatedAt)` en las 5.
- `sync_state`: `epoch` por usuario (invalidación total de cachés locales).
- `sync_op_log`: idempotencia del push por `clientOpId` (constraint unique).
- `settings/reset` además limpia las tablas de sync del usuario.

### 2. API

- **`GET /api/sync/pull?since=<cursor>`** — delta por usuario de las 5
  entidades (tumbas incluidas), paginado (`BATCH_LIMIT=500`, `hasMore`),
  devuelve `{ cursor, epoch, hasMore, entities }`.
- **`POST /api/sync/push`** — batch FIFO de ops
  `{ clientOpId, entity, action, id?, data? }`:
  - Idempotente: ops ya aplicadas → `replayed` (sin duplicar efectos).
  - Whitelist de campos por entidad (mass-assignment seguro) + validación de
    requeridos + conversión de fechas.
  - `pigeons.delete` = **baja** (status INACTIVE + historial de perfil,
    paridad con `DELETE /api/pigeons/[id]`); el resto de entidades usan
    tumba `deletedAt`.
  - Verificación de propiedad en cada op (401 sin sesión, `conflict` si el
    recurso es ajeno o fue borrado en el servidor).
- **Soft delete en rutas existentes**: `captures/[id]` y `transactions/[id]`
  DELETE ahora hacen `UPDATE deletedAt`; todos los listados/agregados
  (`pigeons`, `breedings`, `captures`, `by-pigeon`, `treatments`, `calendar`,
  `transactions`, `summary`, `statistics`, `eligible`, sub-rutas por paloma)
  filtran `deletedAt: null`.

### 3. Cliente (`src/lib/sync/`)

| Archivo | Rol |
|---|---|
| `types.ts` | Tipos compartidos + `genId()` (uuid cliente) |
| `local-db.ts` | Dexie (IndexedDB) perezoso + **interfaz `LocalStore`** (sustituible por SQLite nativo sin tocar motor ni pantallas) |
| `store.ts` | Estado para la UI (`useSyncExternalStore`) |
| `engine.ts` | `fullSync()` (pull → push FIFO → re-pull), `syncMutate()`, lecturas `getCachedRows`/`cacheRows` |
| `provider.tsx` | Disparadores: arranque, reconexión, visibilidad, foreground APK (`@capacitor/app`), intervalo 5 min, manual |

- **`syncMutate`** es el ÚNICO camino de mutación de las entidades
  sincronizadas: aplica local (optimista) + envía por `/api/sync/push`; sin
  red → outbox (FIFO) y toast "guardado offline". Respuesta `conflict` →
  revierte el optimismo.
- 401: el outbox **no se purga** (se reintenta tras re-login).
- Cursor con guard anti-regresión; cambio de `epoch` o de usuario local →
  wipe + re-pull completo.
- `offline-queue.ts` reescrito sobre el motor (API pública intacta para
  Header/AdminScreen): el badge "Offline (N)" ahora muestra el pendiente real.

### 4. Pantallas cableadas (patrón para las demás)

- **Mi Palomar**: cache-first (espejo local al instante) + espejo en cada
  lectura online + sin red muestra datos locales filtrados.
- **Alta de paloma** (`AddPigeonForm`): create vía sync (offline OK).
- **Perfil de paloma**: edición y baja vía sync (offline OK, con reflejo
  local si se encola).
- **Capturas**: listado cache-first (resuelve la paloma captora desde el
  espejo local) + alta vía sync (offline OK) + catálogos (colores/razas)
  cacheados en localStorage.
- **Configuración**: tarjeta "Sincronización" (estado online/offline,
  pendientes, última sync, botón manual → evento `palomagest-sync-now`).

Pendientes de cableado (mismo patrón, sin cambios de arquitectura):
tratamientos, reproducción, compra-venta (listados/mutaciones), edición de
capturas. El motor y los endpoints ya las soportan.

## Tests

- `src/lib/sync/__tests__/engine.test.ts` (8 tests): outbox optimista, adopción
  de versión del servidor, conflicto con reversión, tumbas, época, cambio de
  usuario, FIFO + conflicto, red caída conserva el outbox.
- Suite completa: 108/108.

## Limitaciones documentadas

- LWW por registro (sin merge a nivel de campo).
- Compras de paloma offline: el cliente debe encolar primero la op de la
  paloma y luego la transacción (FIFO del outbox lo garantiza); el push no
  crea palomas implícitas.
- Tratamientos creados offline: se registra el tratamiento; los planes de
  notificación se generan solo en el flujo online.
- Competencias/Mercado (globales): fuera del sync por ahora.
