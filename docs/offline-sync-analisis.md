# Análisis: persistencia local con sync bidireccional en la APK

Fecha: 2026-09-06 · Estado en el momento del análisis: commit `94db66c` (v3.7.0).

> ✅ **Implementado** en la v3.8.0 (ver `docs/offline-sync-implementacion.md`
> y el commit correspondiente). Este documento conserva el análisis original
> que motivó el diseño.

---

## 1. Diagnóstico del estado actual (v3.7.0)

Revisión completa del camino de datos (offline-queue, api, pantallas, schema):

| # | Hallazgo | Evidencia |
|---|---|---|
| 1 | **La "cola offline" estaba muerta** | `offlineQueue.enqueue()` no tenía ni un caller en toda la app. El banner del Header ("Offline (N)") siempre mostraría 0 |
| 2 | **Si se encolara algo, fallaría** | `processQueue()` usaba `fetch` crudo: sin JWT (Fase 0 → 401) y sin `API_BASE_URL` (URL relativa no resuelve en la APK) |
| 3 | **Cero caché de lecturas** | Las pantallas hacen `apiFetch` en cada montaje → sin red = spinner/estado vacío. Tanstack Query declarado pero sin uso |
| 4 | **Schema no sync-ready** | IDs `cuid()` generados por el servidor (imposible crear referencias offline), hard deletes (registros fantasma), sin índice `[userId, updatedAt]`. A favor: `updatedAt` ya existía en los 6 modelos principales |
| 5 | **localStorage como almacén** | Cuota ~5 MB, API síncrona — inservible como espejo de datos |
| 6 | ✅ **JWT de 30 días** | `createJWT(..., 30)` → ventana amplia para sync diferido |

Conclusión: la APK sin datos móviles mostraba una pantalla vacía; ningún
registro hecho en el campo llegaba al servidor.

## 2. Opciones de persistencia local evaluadas

| Opción | Veredicto | Razones |
|---|---|---|
| localStorage | ❌ | 5 MB, síncrono, sin índices; solo apto para la cola de operaciones |
| **IndexedDB (Dexie)** | ✅ elegida | Misma base de código en APK/web/PWA/Telegram, asíncrona, índices, decenas de MB, persistente en la data-dir de la app |
| SQLite (`@capacitor-community/sqlite`) | ✅ upgrade path | Nativa, blindada contra limpiezas del WebView, opción SQLCipher. Coste: plugin nativo (recompilar APK) y dos implementaciones. Se deja detrás de la interfaz de repositorio para poder migrar |
| WatermelonDB / RxDB | ⚠️ sobredimensionadas | RN / backend de replicación propio; curva alta para el tamaño del proyecto |
| PowerSync / ElectricSQL | ❌ | Servicio extra que desplegar (coste + latencia desde Cuba) |

## 3. Arquitectura implementada (resumen)

- **Local**: Dexie (IndexedDB) detrás de una interfaz de repositorio, con
  tablas espejo por entidad + outbox + metadatos (cursor/epoch).
- **Schema (Prisma)**: `deletedAt` (soft delete) en Pigeon, Breeding, Capture,
  Treatment, Transaction + índices `@@index([userId, updatedAt])`; tablas nuevas
  `sync_state` (epoch por usuario) y `sync_op_log` (idempotencia por clientOpId).
- **Endpoints**: `GET /api/sync/pull?since=<cursor>` (delta por usuario con
  tumbas) y `POST /api/sync/push` (batch ordenado, idempotente, con whitelist
  de campos por entidad y verificación de propiedad).
- **Motor**: ciclo pull → push (FIFO) → re-pull al abrir la app, al reconectar
  y al volver a primer plano; wipe local si cambia el epoch (p. ej. tras
  "borrar todos mis datos").
- **Conflictos**: servidor autoritativo con LWW por registro (`updatedAt`);
  idempotencia garantizada por `clientOpId` único por operación.
- **UI**: mutaciones de las entidades sincronizadas van SIEMPRE por
  `/api/sync/push` (un solo camino online/offline), con aplicación local
  optimista y outbox si falla la red; el Header muestra el pendiente real y
  Configuración ofrece sincronización manual.

## 4. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Doble contabilidad en Transaction al reintentar | `clientOpId` + constraint único en `sync_op_log` (mismo batch → replay) |
| Registros fantasma por hard delete | Soft delete (`deletedAt`) + tumbas en el pull |
| 401 tras revocación (tokenVersion, Fase 2) | El outbox NO se purga con 401: se conserva y se reintenta tras re-login |
| JWT expira estando offline (30 días) | Aviso claro; los datos locales sobreviven |
| Migración de usuarios existentes | La caché local empieza vacía y se llena con el primer pull |
| Limpieza del WebView sobre IndexedDB | Aceptado (dato no crítico: el servidor es la fuente); upgrade path a SQLite nativo |
| updatedAt generado en Vercel (reloj de app) | Cursor por estricta monotonía por registro; duplicados en el pull son inofensivos (upsert por id) |

## 5. Límites conocidos

- Competencias y Mercado (entidades globales/compartidas) quedan fuera del
  sync inicial: solo lectura online, como hasta ahora.
- LWW por registro: si dos dispositivos editan campos distintos del mismo
  registro, gana el último write completo (sin merge a nivel de campo).
- El primer sync descarga todo el palomar del usuario (sin paginación por
  defecto más allá del límite por lote).
