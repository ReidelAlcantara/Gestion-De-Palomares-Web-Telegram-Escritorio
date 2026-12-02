# Plan Fase 3 — Rendimiento y escalabilidad (informe de auditoría §7, ítems 1–8)

> **Base:** `main` en `f8e4dbf` (v4.16.0). **Criterio de salida del informe:** dashboard/estadísticas
> responden con datos grandes dentro de un presupuesto acordado y no cargan colecciones enteras
> innecesariamente.
>
> **Estado: COMPLETADO (B1 ✓ v4.17.0 · B2 ✓ v4.18.0 · B3 ✓ v4.19.0 · B4 ✓ v4.20.0 · B5 ✓ v4.21.0 ·
> B6 ✓ cierre) — producción en 4.21.0, smoke 26/26 verde, criterios de salida §B6 verificados.**

## Estado de entrada (qué ya estaba hecho antes de esta fase)

| Ítem del informe | Estado a v4.16.0 | Evidencia |
|---|---|---|
| 1. Estadísticas con agregaciones SQL (`count`, `sum`, `groupBy`, top-N) | ✅ **completo desde v4.9.0 (PG-20)** | `/api/statistics` 100 % agregado en PostgreSQL (groupBy sexo/rol/color/raza/enfermedad/medicamento/clima, top-5 con `take`, `date_trunc` en UNA query, `findFirst orderBy desc`); `transactions/summary` agregado (P2-21). Esta fase lo VERIFICA (no lo reescribe) y lo protege con cuotas (B1). |
| 2. Ventanas temporales y snapshots mensuales | ✅ **completo** | Cron `monthly-snapshot` (vercel.json, día 1): lotes con cursor + presupuesto de tiempo, upsert idempotente (userId,año,mes); ventanas de 6 meses en la tendencia (`createdAt >= trendStart`) y ventanas de mes en capturas/KPIs. |
| 3. Paginación por cursor en listados crecientes | 🟡 **parcial (PG-21 diferido a esta fase)** | `parseListPagination` valida `?limit/?offset` con tope 200, pero **sin `limit` la ruta devuelve TODO** (pantallas y selectores cargan colecciones enteras por HTTP). **B2 lo cierra.** |
| 4. EXPLAIN ANALYZE + índices compuestos | ❌ pendiente (PG-22: "según planes reales, no por intuición") | Solo índices de una columna + `(userId, updatedAt)` del sync. **B3.** |
| 5. Medir pool de Neon | ❌ pendiente (PG-22: "tarea operativa") | Pool `max: 5` por instancia (v4.3.3) sin medición documentada. **B3.** |
| 6. Limitar payload de subida antes de parsear JSON | 🟡 parcial (PG-23) | 413 por `Content-Length` ANTES de leer/parsear + techo post-parseo + magic bytes + dimensiones post-subida (40 MP, destroy). Falta "procesar imágenes antes de cargar a Cloudinary". **B4.** |
| 7. Actualización PWA con pestañas abiertas + ninguna respuesta autenticada cacheada | ❌ **pendiente (PG-30) — hallazgo nuevo de esta fase:** el sw.js desplegado registra una ruta runtime `NetworkFirst` (cache `apis`) para TODAS las GET `/api/**` — default de `@ducanh2912/next-pwa` — es decir, respuestas autenticadas SÍ se cachean en Cache API. | **B5.** |
| 8. Límites y cuotas a reportes costosos | ❌ pendiente | `/api/statistics` (15+ queries), `/api/dashboard/stats` (7 counts), `/api/dashboard/activity` (5 findMany), `/api/transactions/summary` (groupBy), `/api/admin/stats` — sin rate limit por usuario. **B1.** |

---

## B1 — Cuotas a reportes costosos (ítem 8) · v4.17.0

**Riesgo que cierra:** un usuario autenticado (Pro) puede martillar dashboard/estadísticas/summary y
convertir los reportes en vector de agotamiento de recursos (Neon free: compute compartido).

- `src/lib/rate-limit.ts`: helper nuevo `dbReportRateLimit(key, max, windowMs)` — contador
  deslizante **persistido** (misma tabla `rate_limit_hits` + advisory lock de PG-14) porque el
  objetivo es proteger la BD: el bypass multi-instancia del limitador en memoria relajaría
  exactamente el tope que queremos exacto. Ventana 10 min.
- Cuotas por endpoint (por `userId`, TODAS autenticadas; degradación a memoria solo si la BD no
  responde, igual que PG-14):
  - `GET /api/statistics` — 30 / 10 min (pantalla bajo demanda; el smoke diario no la toca).
  - `GET /api/dashboard/stats` — 60 / 10 min (portada; el pull-to-refresh no la dispara sola).
  - `GET /api/dashboard/activity` — 120 / 10 min (feed ligero, ya limitado a 50).
  - `GET /api/transactions/summary` — 60 / 10 min.
  - `GET /api/admin/stats` — 30 / 10 min (ya gated a admin).
- Respuesta 429 con `{ error, retryAfter }` + header `Retry-After`. Se comprueba DESPUÉS de
  autenticar (401 gana) y ANTES de tocar la capa de datos.
- **Pruebas:** contratos de los helpers (límites exactos, ventana, keys distintos por endpoint) +
  tests de ruta (1ª llamada pasa, tope alcanzado → 429, ventana expirada → pasa) siguiendo el patrón
  de mock de `dbCheckRateLimit` de las suites existentes.

**Aceptación B1:** ninguna de las 5 rutas ejecuta una query de reporte cuando el usuario agotó su
cuota; el 429 llega con `Retry-After` y sin tocar Prisma.

## B2 — Paginación por cursor + límite por defecto y máximo (ítem 3, PG-21) · v4.18.0

**Riesgo que cierra:** las GET de listado de tablas crecientes (pigeons/captures/treatments/
transactions/breedings/competitions) devuelven TODO el historial en una respuesta HTTP cuando el
caller no pasa `?limit` — con un usuario Pro de años (10k capturas) cada visita a la pantalla
transfiere megabytes y el espejo se reconstruye entero por red.

- **Servidor** (`src/lib/pagination.ts` v2 + 6 rutas):
  - `defaultLimit: 100` para las 6 rutas (sin `?limit` ya NADIE recibe una colección entera).
  - **Cursor keyset** `?cursor=<ms>|<id>`: orden estable `[{col: 'desc'}, {id: 'desc'}]` y filtro
    `col < v OR (col = v AND id < cursorId)` — paginación profunda O(1) (el offset es O(n) en
    profundidad). Columna por ruta: `createdAt` (pigeons/treatments/transactions/breedings/
    competitions→`date`… ver tabla interna), `captureDate` (captures).
  - `offset` se mantiene (compatibilidad market/notifications) y sigue sujeto a `MAX_LIST_LIMIT=200`.
  - El sync NO cambia: `/api/sync/pull` ya es keyset por `(updatedAt, id)` con `hasMore`.
- **Cliente:** helper `fetchAllPages(path)` (bucle con `?limit=100&cursor=…` hasta página corta,
  guard anticiclado 500 páginas) — lo consumen las pantallas/selectores que hoy cargan el conjunto
  completo: MiPalomar (+ KPIs), Capturas, Tratamientos, Reproducción, CompraVenta (transactions),
  Competiciones, y los selectores de palomas (`?status=ACTIVE`) de los 6 formularios. El espejo
  (`cacheRows`) se alimenta página a página.
  - Los callers ya acotados no cambian: market (default 60 + load-more con offset),
    notifications (`?limit=20`), CommandPalette (`?limit=5`), `dashboard/activity` (default 8).
- **Pruebas:** `pagination.test.ts` (validación del token cursor, default, tope, offsets
  inválidos) + tests de ruta por endpoint (default 100, cursor devuelve la página siguiente
  correcta, fin de lista) + test del helper cliente (bucle, guard, última página corta).

**Aceptación B2:** ninguna GET de listado puede responder con más de `MAX_LIST_LIMIT` filas; el
conjunto completo se reconstruye solo por páginas encadenadas por cursor; todas las pantallas y
selectores siguen viendo el conjunto completo con la misma UX.

## B3 — Índices compuestos por EXPLAIN ANALYZE REAL + medición del pool de Neon (ítems 4–5, PG-22) · v4.19.0

**Método (lo exige el informe: "planes reales, no por intuición"):**

1. **Branch de Neon** `audit-fase3` del proyecto (copia de la BD real, aislada): conectar por su
   URI propia (nunca por la de producción), sembrar un usuario sintético con volumen realista
   (≈10k capturas, 5k transacciones, 3k tratamientos, 1k reproducciones, 500 palomas) para que el
   planificador decida con estadísticas de volumen (matriz de aceptación del informe: "usuario
   con 10.000 registros sintéticos").
2. `EXPLAIN (ANALYZE, BUFFERS)` de las 5 familias del informe: listados (capturas, tratamientos,
   transacciones, reproducciones), `sync/pull` keyset, counts del dashboard y groupBy de
   estadísticas. Se documentan los planes ANTES.
3. **Índices compuestos** solo donde el plan lo justifica (candidatos a medir: transactions
   `(userId, type, value DESC)` y `(userId, createdAt DESC)`; captures `(userId, captureDate DESC)`
   y `(userId, capturerPigeonId)`; treatments `(userId, createdAt DESC)`/`(userId, startDate)`;
   breedings `(userId, state)`; pigeons `(userId, createdAt DESC)`; sync `(userId, updatedAt, id)`).
   Se crean EN el branch, se re-ejecutan los EXPLAIN y se mide la mejora (ANTES/DESPUÉS real).
   Los que no paguen su costo NO entran.
4. **Pool de Neon (ítem 5):** lectura de `pg_stat_activity`/`pg_stat_statements` (producción,
   read-only) + documentación del hecho estructural clave: la app conecta por el endpoint
   **-pooler (PgBouncer, modo transacción)** — `max: 5` por instancia se multiplexa server-side y
   los advisory locks usados son `pg_advisory_xact_lock` (nivel transacción ⇒ compatibles con
   pooling transaccional; los de sesión NO lo serían). Medición de conexiones/estado/espera +
   consultas lentas, y veredicto sobre `max: 5`.
5. **Migración Prisma** con los índices ganadores + doc `docs/fase3-explain-analisis.md` con
   planes, números y decisiones. El branch se elimina al cerrar.
6. **Verificación de volumen (ítem 1 + criterio de salida de la fase):** sobre el branch con los
   10k sintéticos, las estadísticas completas corren por agregaciones (los EXPLAIN lo demuestran:
   sin `Seq Scan` sobre filas devueltas a memoria, solo agregación) y se mide su latencia.

**Aceptación B3:** migración desplegada con índices justificados por planes medidos (no por
intuición) + documento con números antes/después + medición del pool documentada + veredicto.

## B4 — Upload: procesar la imagen ANTES de subir (ítem 6, cierre de PG-23) · v4.20.0

**Riesgo que cierra:** hoy el payload viaja SIN procesar: una foto de 8–12 MP del teléfono se
sube entera por la red móvil en base64 (~1,4×) para que Cloudinary la redimensione DESPUÉS —
latencia y datos móviles quemados, y el techo de 4 MB de la ruta rechaza fotos modernas
legítimas.

- `src/lib/image-resize.ts` (nuevo, cliente): `prepareImageForUpload(file)` — canvas con tope de
  dimensión 1920 px (lado mayor) y re-codificación JPEG/WebP q 0.85 SOLO cuando la imagen lo
  necesita (dimensión > 1920 o peso > 1,2 MB); passthrough intacto para PNG pequeños, GIF (animado),
  HEIC/AVIF (el canvas no debe romperlos). Resultado típico: foto 12 MP / 5 MB → ~0,3–0,4 MB.
- Se cablea en los 6 puntos de subida (AddPigeonForm, PigeonGallery, PigeonProfileScreen,
  CompraVentaScreen, ConfiguracionScreen, LoftSetupScreen) ANTES del data URL.
- El servidor NO se relaja: Content-Length 413 pre-parseo, magic bytes, techo base64 y 40 MP
  post-subida siguen como capas (defensa en profundidad — B4 reduce el caso común, no la garantía).
- **Pruebas:** suite jsdom del helper (passthrough de pequeño/GIF, re-codificación con canvas
  mockeado, fallo de canvas → devuelve el original sin romper el flujo) + test de que los
  callers llaman `prepareImageForUpload` antes del fetch (spy).

**Aceptación B4:** ninguna subida de foto legítima moderna excede el techo de payload; el peso
típico baja ~10× antes de tocar la red; los formatos raros siguen pasando como hoy.

## B5 — PWA: sin caché de `/api/**` autenticada + actualización con pestañas abiertas (ítem 7, PG-30) · v4.21.0

**Hallazgo (verificado contra el sw.js desplegado en producción):** el plugin registra por default
`NetworkFirst` (cache `apis`, 16 entradas, 24 h) para TODAS las GET same-origin `/api/**` —
respuestas AUTENTICADAS (palomas, capturas, estadísticas, perfil) quedan en Cache API sobreviviendo
al logout y visibles para el siguiente usuario del dispositivo. Redundante además: el offline de
datos ya lo resuelve el espejo Dexie por diseño.

- **next.config.ts:** `workboxOptions.runtimeCaching` EXPLÍCITO (reemplaza los defaults del
  plugin — verificado en su código: un array propio sustituye al default) con las entradas
  seguras (fuentes Google, estáticos de imagen/audio/video/fuentes/JS/estilos, data estática
  `.json/.xml/.csv` same-origin, `pages`/`pages-rsc` de Next que ya excluyen `/api`) y **SIN la
  regla `apis`**. `start-url` (documento) la sigue generando el plugin (NetworkFirst — correcto,
  el HTML no lleva datos personales).
- **Notificación de actualización (PG-30):** listener de `controllerchange` a nivel AppShell:
  cuando un SW nuevo toma el control con la pestaña abierta (skipWaiting+clientsClaim se
  CONSERVAN — lección W-4), aparece un aviso no bloqueante "Nueva versión disponible — Recargar".
  Recarga solo con acción del usuario; la pestaña abierta sigue viva mientras tanto.
- **Fallback de recarga segura para chunks renombrados:** `ScreenErrorBoundary` detecta errores de
  carga de módulo dinámico ("Failed to fetch dynamically imported module" / "Loading chunk") y
  ofrece "Recargar la app" (reload completo) además de Reintentar/Volver — es el caso real de una
  pestaña vieja tras un deploy.
- **Verificación con pestaña abierta (ajuste de implementación):** el harness de e2e-flows corre
  contra `next dev`, que DESACTIVA la PWA por diseño (el plugin genera un SW NetworkOnly en dev) —
  el flujo con SW real exige un build de producción. Implementado en cuatro capas:
  1. **`scripts/verify-sw.mjs` (bloqueante en CI, tras el build):** el sw.js generado NO contiene
     la regla (cacheName "apis", la cláusula `/api/auth/callback` ni el matcher positivo
     `!!var.startsWith("/api/")`) y SÍ conserva las reglas seguras. Validado en ambos sentidos:
     pasa contra el sw.js nuevo y FALLA contra el sw.js viejo desplegado (regresión detectada).
  2. **`scripts/verify-sw-update.mjs` (reproducible local):** contra un `next start` real:
     SW controla la pestaña → ninguna cache de /api → GET /api/version sin entrada en cache →
     deploy simulado (sw.js mutado + registration.update()) → la pestaña ABIERTA recibe el
     aviso "Nueva versión disponible" → "Recargar" restaura la app. **Ejecutado 5/5 en verde**
     en esta fase (evidencia en el seguimiento).
  3. **Smoke diario de producción:** aserción sobre el sw.js DESPLEGADO (la regla no puede
     volver sin romper el monitoreo).
  4. **Matriz manual de producción** en `fase3-pasos-manuales.md` (pestaña abierta durante un
     deploy real).

**Aceptación B5:** ningún endpoint `/api/**` queda cacheado por el SW (verificado en el sw.js
generado y en runtime); la pestaña abierta durante un deploy recibe aviso y recarga segura.

## B6 — Cierre de la Fase 3 — ✅ CERRADO

**Criterios de salida del informe §7-Fase 3, verificados:**

| Criterio | Evidencia |
|---|---|
| "Dashboard/estadísticas responden con datos grandes dentro de un presupuesto acordado" | `docs/fase3-explain-analisis.md` §7: suite completa de consultas agregadas sobre la rama con 10.000+ registros sintéticos del usuario (112k totales) en ≤4,4 ms/consulta — todas por agregación SQL (planes medidos) y cuotadas (B1) |
| "…y no cargan colecciones enteras innecesariamente" | B2: ninguna GET de listado responde más de 100 filas por defecto / 200 con límite explícito (MAX_LIST_LIMIT), paginación profunda por cursor O(1) (plan medido #2: página 50 = 0,321 ms); B4: la imagen ya no viaja entera |

**Verificaciones de producción (todas en verde):**
- Smoke diario contra producción: **26/26** (ejecutado contra la 4.21.0, incluye la aserción
  nueva "SW sin caché de /api" #26). Nota honesta: el 429 de cuota (B1) y el límite por defecto
  de listados (B2) NO son asertibles en smoke sin sesión (el 401 gana primero — correcto por
  diseño); su cobertura vive en las suites unitarias (`report-rate-limits`, `report-quotas-wiring`,
  6 suites de ruta).
- `verify-sw.mjs` bloqueante en CI tras cada build + `verify-sw-update.mjs` 5/5 en verde local
  (pestaña abierta + deploy simulado).
- Índices compuestos desplegados y verificados en producción (B3) + pool medido y documentado.

**Seguimiento:** `SEGUIMIENTO-2026-12-02-FASE3-RENDIMIENTO.md` con la cadena completa (PR, CI,
deploy, smoke, evidencias).

**Pendiente explícito que queda fuera de la fase** (acordado con el dueño):
- **Rotación de credenciales** (Vercel/GitHub/Neon) al cierre de las fases 3–4 (la Fase 4 del
  informe sigue pendiente).
- Matriz manual de producción de B5 en `docs/fase3-pasos-manuales.md` (pestaña abierta durante
  un deploy real).

**No hay release de APK** (los 5 bloques son web/server; la APK se re-empaqueta cuando el dueño
lo pida — igual que el cierre de la fase 2; `/api/release` responde fail-closed correcto).

## Matriz de verificación por bloque (RESULTADO REAL)

| Bloque | Versión | PR (squash → main) | CI | Producción (deploy READY + smoke) |
|---|---|---|---|---|
| B1 | v4.17.0 | #13 → `3246e04` | ✓ (run 46812775157) | `dpl_GtP4WoF7` ✓ · 401 correcto sin sesión; 429 verificado por suites unitarias (no asertible en smoke sin sesión) |
| B2 | v4.18.0 | #14 → `7b2e304` | ✓ (run 46815173652) | `dpl_EUD1RfppwG` ✓ · default 100/cursor verificados por 6 suites de ruta |
| B3 | v4.19.0 | #15 → `be3feea` | ✓ (run 46817512184) | `dpl_EUD1RfppwG` ✓ · **migración aplicada en producción** (índices verificados por pg_indexes, 2026-12-02 05:37Z) |
| B4 | v4.20.0 | #16 → `33e9b66` | ✓ (run 46818630975) | `dpl_ZxSfj5bnqb` ✓ · /api/version 4.20.0 + SPA 200 |
| B5 | v4.21.0 | #17 → `2e9ed9a` | ✓ (run verde en PR) | `dpl_4c8En5MakA` ✓ · **sw.js desplegado sin regla "apis"** (verify-sw ✓) + **smoke 26/26** |
| B6 | — (docs) | — | — | plan cerrado con evidencias + seguimiento |

Progreso de suite: 825/825 (v4.16.0) → **922/922** (v4.21.0) unitarias · e2e-flows 34/34 ·
smoke 25/25 → **26/26** (aserción SW nueva).
