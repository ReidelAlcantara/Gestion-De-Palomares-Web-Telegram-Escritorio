# Seguimiento 2026-12-02 — Fase 3 EJECUTADA Y CERRADA: rendimiento y escalabilidad (v4.17.0 → v4.21.0)

> Ejecución del [plan fase 3](plan-fase3-rendimiento.md) — los 8 ítems del informe §7
> (auditoría 2026-11-28). Cadena completa **B1 → B6** con PR, CI verde, deploy de producción
> y smoke verificado en cada bloque. Producción en **4.21.0**. Además, el pendiente delegado
> por el dueño (**revocación del secret "Protection Bypass" de Vercel**) quedó ejecutado y
> verificado al inicio de la fase.

---

## 0. Pendiente delegado del dueño — Protection Bypass de Vercel: ✅ RESUELTO

- **Hallazgo:** el CLI de Vercel había creado un secret "Protection Bypass for Automation"
  (`scope: automation-bypass`, creado durante el diagnóstico CSP de la Fase 2, publicado además
  como env var `VERCEL_AUTOMATION_BYPASS_SECRET` del proyecto).
- **Revocación ejecutada** por API en nombre del dueño (equivalente dashboard):
  `PATCH /v1/projects/prj_RAVZAZ…/protection-bypass` con `{"revoke": {…"regenerate": false}}`
  → **HTTP 200, mapa `protectionBypass` vacío**.
- **Verificación:** listado de env vars del proyecto (32) — **cero** variables BYPASS (Vercel
  retiró la env var asociada al revocar). Búsqueda en el repo: 0 referencias a `protection-bypass`
  (el CI no lo usaba — revocación sin romper nada).
- **Smoke tras la revocación:** producción sana (SPA 200, `/api/version` OK).

## 1. Cadena de bloques (todos: branch → PR → CI verde → merge squash → deploy READY → smoke)

| Bloque | Hallazgo/ítem | PR | Versión | Deploy producción |
|---|---|---|---|---|
| **B1** — Cuotas a reportes costosos | Ítem 8: estadísticas (15+ queries), dashboard/stats (7 counts), dashboard/activity, transactions/summary y admin/stats corrían sin cuota | [#13](https://github.com/ReidelAlcantara/Gestion-De-Palomares-Web-Telegram-Escritorio/pull/13) → `3246e04` | v4.17.0 | `dpl_GtP4WoF7` ✓ |
| **B2** — Paginación por cursor + límite por defecto | Ítem 3 (PG-21 diferido): sin `?limit` las GET devolvían TODO el historial | [#14](…)→ `7b2e304` | v4.18.0 | `dpl_EUD1RfppwG` ✓ |
| **B3** — Índices compuestos por EXPLAIN real + pool medido | Ítems 4–5 (PG-22 "tarea operativa") | [#15](…)→ `be3feea` | v4.19.0 | `dpl_EUD1RfppwG` ✓ + **migración aplicada** |
| **B4** — Procesar imagen ANTES de subir | Ítem 6 (resto de PG-23): la foto viajaba entera por la red | [#16](…)→ `33e9b66` | v4.20.0 | `dpl_ZxSfj5bnqb` ✓ |
| **B5** — SW sin caché de /api + actualización con pestaña abierta | Ítem 7 (PG-30 "riesgo aceptado") + **hallazgo nuevo crítico** | [#17](…)→ `2e9ed9a` | v4.21.0 | `dpl_4c8En5MakA` ✓ + sw.js verificado |
| **B6** — Cierre | Criterios de salida + evidencias + este documento | — | — | smoke **26/26** |

## 2. Lo que entró, por bloque

### B1 — Cuotas a reportes (v4.17.0)
- `checkReportRateLimit(userId, kind)` con el contador **persistido** (misma infra de PG-14:
  `rate_limit_hits` + advisory lock — el objetivo es proteger la BD y el tope debe ser exacto
  entre instancias): statistics **30**/10min, dashboard/stats **60**, dashboard/activity **120**,
  transactions/summary **60**, admin/stats **30** (tras el gate de admin: un 403 no gasta cuota).
- Guard order verificado por tests: 401 → 403 → **429 (Retry-After)** → BD. Con la cuota
  agotada, ninguna de las 5 rutas ejecuta UNA sola query de reporte.
- Tests: contrato de presupuestos + tope exacto (30 → 31.ª bloqueada) + aislamiento por
  (kind, userId) + wiring de las 5 rutas sin tocar BD.

### B2 — Paginación por cursor (v4.18.0)
- `pagination.ts` v2: **`DEFAULT_LIST_LIMIT = 100`** en las 6 rutas de listados crecientes —
  sin `?limit` ya NADIE recibe una colección entera por HTTP. **Cursor keyset** `?cursor=<ms>|<id>`
  (orden estable `[{col} desc, {id} desc]`, condición como `where.AND` sin pisar los OR de
  búsqueda) + header **`x-next-cursor`** cuando la página salió llena. `cursor`+`offset` → 400.
- `src/lib/list-pages.ts`: **`fetchAllPages`** (bucle 100 → cursor hasta página corta, guard de
  100 páginas). Cableado en las **13 lectoras** que cargaban colecciones enteras (MiPalomar+KPIs,
  Capturas, Tratamientos, Reproducción, CompraVenta, Competiciones y los 7 selectores
  `?status=ACTIVE`). El espejo offline se alimenta página a página — misma UX.
- El sync NO cambia (ya era keyset por `(updatedAt, id)`).

### B3 — Índices con EXPLAIN ANALYZE real + pool (v4.19.0)
- **Método (lo que exige el informe: "planes reales, no por intuición")**: rama aislada de Neon
  (`audit-fase3`) con **usuario sintético de 10.000+ registros** (12.000 capturas, 6.000
  transacciones, 3.000 tratamientos, 1.200 reproducciones, 500 palomas) **+ 165.000 filas de
  ruido** de 40 usuarios, para que el planificador decidiera con tablas GRANDES. Producción
  intocada (solo lectura para el pool). Script reproducible: `scripts/fase3-explain-audit.mjs`.
- **Hallazgo medido:** los listados de capturas/transacciones **paginaban con el índice GLOBAL
  de fecha caminando filas de OTROS usuarios** — 922–975 buffers para servir 100 filas propias
  (el coste crecía con el tamaño TOTAL de la tabla).
- **Migración `20261202060000_fase3_composite_indexes`**: `(userId, col-de-orden, id)` en las 5
  tablas + `(userId, type, value DESC)` en transactions; los `(userId)` sueltos (subsumidos por
  el prefijo) retirados — índices netos iguales o MENOS.
- **Resultados medidos:** páginas −61 %…−91 %, página 50 por cursor 0.321 ms (paginación O(1)),
  mayor venta −94 %, count del mes −89 %. **Rechazados con planes en la mano y documentados**:
  `(userId, updatedAt, id)` del sync (el existente ya resuelve el keyset) y
  `(userId, capturerPigeonId)` del top captores (la agregación lee todas las filas del usuario
  de cualquier forma).
- **Pool de Neon (ítem 5):** max_connections **901**, uso real ≤10 por **PgBouncer (-pooler,
  modo transacción)**, cero esperas de lock; advisory locks de la app son de transacción
  (compatibles con el pooling — las migraciones van por conexión directa, P1002 documentado);
  `pg_stat_statements` no disponible en el plan (documentado). **Veredicto: `max: 5` por
  instancia correcto — el cuello medido era el escaneo cruzado, no el pool.**
- Evidencia completa: `docs/fase3-explain-analisis.md` (ANTES/DESPUÉS de las 17 consultas).
  La migración se probó **end-to-end con `prisma migrate deploy` sobre la rama** antes de
  subir. La rama de auditoría se eliminó al cerrar (datos sintéticos + endpoint + credencial
  local).
- **Aplicada en producción** (verificado por `pg_indexes` + `_prisma_migrations` el
  2026-12-02 05:37Z, durante el deploy).

### B4 — Imagen procesada antes de subir (v4.20.0)
- `src/lib/image-resize.ts`: `prepareImageForUpload(file)` — tope **1920 px** de lado mayor +
  re-codificación **JPEG q0.85** solo cuando hace falta (dimensión > 1920 o peso > 1,2 MB).
  Passthrough: GIF animado/HEIC/AVIF, imágenes ya razonables; **PNG conserva PNG**
  (transparencia); canvas que empeora → gana el original. **Ante cualquier fallo, el archivo
  original intacto** — la subida nunca se rompe.
- Cableado en los **6 puntos de subida**. El servidor NO se relaja (413 pre-parseo, magic
  bytes, techo base64, 40 MP — defensa en profundidad).
- Tests: 15 nuevos (passthrough × 7, re-codificación × 2, canvas mockeado) + contrato de
  wiring en los 6 callers.

### B5 — SW blindado + actualización con aviso (v4.21.0) — incluye hallazgo nuevo
- **HALLAZGO (verificado contra el sw.js desplegado a v4.20.0):** el default del plugin
  `@ducanh2912/next-pwa` registraba una ruta runtime **NetworkFirst (cacheName `"apis"`, 16
  entradas, 24 h) para TODAS las GET same-origin `/api/**`** — **respuestas AUTENTICADAS
  quedaban en Cache API sobreviviendo al logout**, legibles por el siguiente usuario del
  dispositivo. Redundante además: el offline de datos lo resuelve por diseño el espejo Dexie.
- `runtimeCaching` EXPLÍCITO en `next.config.ts` (verificado en el código del plugin: un array
  propio reemplaza los defaults) con las mismas reglas seguras verbatim **EXCEPTO la regla
  `apis` — eliminada**.
- **PG-30 ("notificación al usuario"):** `useSwUpdateToast` en AppShell — SW nuevo reclama la
  pestaña abierta → toast no bloqueante "Nueva versión disponible" con acción "Recargar"; sin
  auto-recarga (la pestaña nunca se tumba sola); claim inicial suprimido; sin overlays en QvaPay.
- **Recarga segura para chunks renombrados:** `ScreenErrorBoundary` detecta errores de
  importación dinámica (Chromium/Firefox/Safari/Webpack) → "Hay una versión nueva de la app" +
  "Recargar la app" (donde "Reintentar" no puede funcionar).
- **Compuertas permanentes:** `scripts/verify-sw.mjs` **bloqueante en CI tras cada build**
  (validado en ambos sentidos: pasa contra el nuevo, **falla contra el viejo desplegado**) +
  aserción en el smoke diario + `scripts/verify-sw-update.mjs` (flujo completo reproducible:
  **ejecutado 5/5 en verde** — SW controla la pestaña, ninguna cache de /api, GET /api/version
  sin entrada en cache, deploy simulado con sw.js mutado → la pestaña ABIERTA recibe el aviso →
  "Recargar" restaura la app) + `docs/fase3-pasos-manuales.md` (matriz manual de producción).

## 3. Verificación de producción (por bloque, la cadena completa)

1. **CI** de cada PR (typecheck + tests + lint + build + audit + e2e-flows): verde × 5.
2. **Deploy de producción** de cada merge: READY × 5 (`dpl_GtP4WoF7`, `dpl_EUD1RfppwG` ×2,
   `dpl_ZxSfj5bnqb`, `dpl_4c8En5MakA`).
3. **Migración B3 aplicada en producción** (índices verificados por `pg_indexes`).
4. **Smoke completo contra producción (4.21.0): 26/26** — incluye la aserción nueva #26
   ("el sw.js servido NO contiene la regla apis") y todas las regresiones de Fases 0–2.
5. **sw.js desplegado verificado** con `verify-sw.mjs` (ninguna respuesta de /api/** cacheada).

## 4. Incidencias del camino (todas resueltas)

| # | Incidencia | Resolución |
|---|---|---|
| 1 | Falsa alarma de sintaxis en `AddBreedingForm` ("const alesRes…" alfanumérico raro) | Artefacto del renderizado de la salida: la secuencia literal `[m` se "comía" en los logs. El archivo real dice `const [malesRes` y compila perfecto (verificado con hexdump + tsc). Sin cambio alguno |
| 2 | El mock del test del calendario devolvía `{ok, json}` plano y el nuevo `fetchAllPages` lee `res.headers` | Mock actualizado a `Response` real (el contrato del helper exige headers) |
| 3 | Seed de la rama Neon: casts de enum en Postgres (`'MALE'::"Sex"`, arrays de enum elemento a elemento) | Corregido; cleanup+re-seed idempotente |
| 4 | Índices creados a mano en la rama quedaron en minúsculas (identificadores sin comillas → Postgres los dobla) | Sin impacto en planes; la MIGRACIÓN usa los nombres citados de convención Prisma y se probó end-to-end con `migrate deploy` en la rama antes de subir |
| 5 | Aserción naive de `verify-sw.mjs` (cualquier `startsWith("/api/")`) fallaba contra el nuevo sw.js | Refinada a las 3 huellas dactilares EXCLUSIVAS de la regla peligrosa (cacheName "apis", cláusula /api/auth/callback, matcher positivo `!!var.startsWith`) — las reglas "pages" seguras usan la NEGACIÓN `!pathname.startsWith("/api/")` legítimamente. Validada contra nuevo (pasa) y viejo (falla) |
| 6 | OOM del sandbox durante `next build` (fase TS-check) para la verificación local de B5 | tsc pasó standalone; build local completado con salto temporal del type-check de next (flag local jamás commiteado, revertido inmediatamente); el CI ejecuta el build completo en cada PR |

## 5. Criterios de salida de la Fase 3 — ✅ CERRADOS

| Criterio (informe §7) | Evidencia |
|---|---|
| "Dashboard/estadísticas responden con datos grandes dentro de un presupuesto acordado" | Suite completa de consultas agregadas sobre 10.000+ registros sintéticos del usuario (112k totales) en **≤4,4 ms/consulta**, todas por agregación SQL (planes medidos, `docs/fase3-explain-analisis.md` §7) y cuotadas (B1) |
| "…no cargan colecciones enteras innecesariamente" | Ninguna GET de listado responde >100 filas por defecto / >200 con límite (B2); paginación profunda O(1) medida; la imagen no viaja entera (B4) |
| Ítems 1–2 ya completos a la entrada (PG-20 v4.9.0 + cron monthly-snapshot) | Verificados de nuevo con los planes reales de B3 (agregación confirmada) y sin regresión (smoke + suites) |
| Ítems 3–8 | B2 (cursor), B3 (EXPLAIN + pool), B4 (imagen), B5 (SW + pestaña abierta), B1 (cuotas) — todos verificados en producción |

## 6. Pendiente explícito

- **Fase 4 del informe** (endurecimiento, observabilidad y producto — ítems 1–9): sigue
  pendiente. Es la última fase antes de la rotación de credenciales.
- **Rotación de credenciales (Vercel/GitHub/Neon)** — compromiso del dueño: **al cierre de las
  fases 3–4**. La Fase 3 quedó cerrada; falta la 4. (El secret "Protection Bypass" SÍ fue
  revocado ya — §0.)
- **Matriz manual de producción de B5** (`docs/fase3-pasos-manuales.md` §1): pestaña abierta
  durante un deploy real, cambio de cuenta sin datos ajenos, Cache Storage sin "apis".
- **Sin release de APK**: los 5 bloques son web/server (la APK vigente sigue en 4.14.0 y
  `/api/release` responde fail-closed correcto por diseño PG-15; cuando el dueño quiera
  empaquetar los cambios web en APK: subir `VERSION` en el repo APK).

---

**Estado del plan fase 3: COMPLETADO (B1 ✓ v4.17.0 · B2 ✓ v4.18.0 · B3 ✓ v4.19.0 · B4 ✓ v4.20.0 · B5 ✓ v4.21.0 · B6 ✓ cierre) — producción en 4.21.0 con smoke 26/26.**
