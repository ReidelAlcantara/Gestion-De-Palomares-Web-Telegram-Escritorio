# Implementación del sync offline bidireccional (v3.8.0 → v3.9.0)

Fecha: 2026-09-06 (v3.8.0) · 2026-09-06 (v3.9.0: cableado completo de las 5
entidades) · Análisis de diseño: `docs/offline-sync-analisis.md`.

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
  - **Handlers especializados por entidad (v3.9.0)** con paridad total de
    reglas de negocio con las rutas REST:
    - `treatments`: create valida fechas, pacientes (`pigeonIds` →
      TreatmentPigeon con `skipDuplicates` para replay idempotente) y
      duplicados simultáneos enfermedad+medicación; update recalcula
      `duration` y, si `endDate` se adelanta a hoy ("completar" offline),
      cancela planes pendientes y escribe historial (paridad con
      `PATCH action=complete`).
    - `breedings`: create valida padres (propiedad/sexo/activos/sin cruce
      activo), corredores, `expectedHatchDate` y estado inicial; update valida
      la máquina de estados (`CROSS_REGISTERED→EGGS_LAID→INCUBATING→
      CHICKS_BORN→COMPLETED`, `FAILED` desde cualquier activo), recalcula
      `expectedHatchDate` y bloquea ediciones sobre terminadas.
    - `transactions`: create valida enums, `value` y **propiedad del
      `pigeonId`** (la paloma no se crea ni se baja aquí: el cliente manda
      antes la op de pigeons correspondiente, FIFO la garantiza).
    - `pigeons.create` acepta `birthBreedingId` (pichones offline, con
      validación de propiedad, estado del cruce y máximo 3 por reproducción —
      paridad con `register-chick`).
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
| `engine.ts` | `fullSync()` (pull → push FIFO → re-pull), `syncMutate()`, lecturas `getCachedRows`/`getCachedRow`/`cacheRows` |
| `adapters.ts` | Conversión fila cruda del espejo → shapes de pantalla (progreso/isActive de tratamientos, pareja/pichones de reproducciones, Decimal de transacciones, resumen financiero local) |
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

### 4. Pantallas cableadas — las 5 entidades (v3.9.0)

- **Mi Palomar**: cache-first (espejo local al instante) + espejo en cada
  lectura online + sin red muestra datos locales filtrados.
- **Alta de paloma** (`AddPigeonForm`): create vía sync (offline OK).
- **Perfil de paloma**: edición y baja vía sync (offline OK, con reflejo
  local si se encola).
- **Capturas**: listado cache-first (resuelve la paloma captora desde el
  espejo local) + alta vía sync (offline OK) + catálogos (colores/razas)
  cacheados en localStorage.
- **Tratamientos (v3.9.0)**: listado cache-first (progreso/isActive
  recalculados por fecha; pacientes por `pigeonIds` o cacheados del GET);
  alta vía sync con pacientes específicos o palomar completo (offline OK,
  vademécum/catálogos en localStorage); detalle cache-first y **cerrar ciclo
  clínico offline** (endDate→hoy: el servidor recalcula duración, cancela
  planes y escribe historial).
- **Reproducción (v3.9.0)**: listado cache-first (pareja resuelta del espejo,
  pichones vía `birthBreedingId`); alta de cruce vía sync (offline OK);
  detalle cache-first con **evolución de fase, marcar fallida y registro de
  pichones** offline (pichón = op de paloma `CHICK` + op de avance de estado,
  FIFO) con validación local de máximo 3.
- **Compra-Venta (v3.9.0)**: listado cache-first + resumen financiero
  computado localmente (ingresos/gastos/balance); alta offline de compras
  (artículo = 1 op; paloma = 2 ops: crear paloma + transacción) y ventas
  (artículo = 1 op; paloma = 2 ops: baja SALE + transacción).
- **Configuración**: tarjeta "Sincronización" (estado online/offline,
  pendientes, última sync, botón manual → evento `palomagest-sync-now`).

- **Capturas — edición y borrado (v3.10.0)**: pantalla de detalle
  (historial por palomo) cache-first con estadísticas y gráfico computados
  en local; **editar captura offline** (todos los campos de la whitelist
  REST, sin reasignar la paloma captora — regla de paridad) y **borrado
  offline con confirmación** (remove local + op delete → tumba en el
  servidor, propagada al resto de dispositivos por pull delta).

## Tests

- `src/lib/sync/__tests__/engine.test.ts` (12 tests): outbox optimista, adopción
  de versión del servidor, conflicto con reversión, tumbas, época, cambio de
  usuario, FIFO + conflicto, red caída conserva el outbox, **venta de paloma
  offline (baja + transacción FIFO)** y **registro de pichón offline (paloma +
  avance de estado FIFO)**, **edición de captura offline (patch optimista +
  op update sin capturerPigeonId)** y **borrado de captura offline (remove
  local + op delete)**.
- `src/lib/sync/__tests__/adapters.test.ts` (9 tests): métricas de
  tratamiento, resolución de pacientes, pichones con edad, coerción Decimal,
  resumen financiero.
- Suite completa: 136/136 (v4.0.0: +5 tests del flujo cuenta→palomar).

## Limitaciones documentadas

- LWW por registro (sin merge a nivel de campo).
- Compras/ventas de paloma offline: el cliente debe encolar primero la op de
  la paloma y luego la transacción (FIFO del outbox lo garantiza); el push no
  crea ni baja palomas implícitas.
- Tratamientos creados offline: se registra el tratamiento (pacientes
  incluidos); los **planes de notificación** solo se generan en el flujo
  online. Completar offline (endDate→hoy) SÍ cancela los planes pendientes
  al sincronizarse.
- Tratamientos: la baja de un paciente individual de un tratamiento
  (TreatmentPigeon) no está cableada offline (no existía flujo REST en la
  UI para ello).
- Calendario de tratamientos (`/api/treatments/calendar`): online-only (se
  oculta sin red; el listado sigue offline).
- Mercado y Competencias (globales): fuera del sync por ahora.
- Marcar fallida una reproducción offline usa update de estado (paridad con
  el DELETE REST, que es lógico); la op `delete` de breedings queda como
  tumba de limpieza (sin flujo UI asociado).
