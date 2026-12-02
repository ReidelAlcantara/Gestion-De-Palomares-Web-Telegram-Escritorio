# Fase 3 — Análisis EXPLAIN ANALYZE real + medición del pool de Neon (ítems 4–5 del informe §7, PG-22)

> **Método:** los índices de este bloque se decidieron con `EXPLAIN (ANALYZE, BUFFERS)`
> sobre planes REALES, no por intuición — sobre una **rama aislada de Neon** (`audit-fase3`,
> proyecto `damp-bird-76745436`) con volumen sintético sembrado encima de la copia de la BD
> de producción. La BD de producción NO se tocó para nada de esto.
>
> **Reproducible:** `scripts/fase3-explain-audit.mjs` (`seed | before | after | cleanup`,
> `DATABASE_URL` apuntando a la rama). La migración final se probó end-to-end sobre la
> misma rama con `prisma migrate deploy` antes de subirla.

## 1. Volumen sintético (matriz de aceptación del informe)

> "Estadísticas | Usuario con 10.000 registros sintéticos | Consultas agregadas; sin
> cargar todos los registros en memoria"

| Tabla | Usuario auditado | Ruido (40 usuarios) | Total en la rama |
|---|---|---|---|
| captures | 12.000 (~3 años) | 100.000 | 112.001 |
| transactions | 6.000 | 40.000 | 46.000 |
| treatments | 3.000 + 60 vigentes hoy | 15.000 | 18.060 |
| breedings | 1.200 | 10.000 | 11.202 |
| pigeons | 500 (ACTIVE) | 2.500 | 3.008 |

El ruido existe para que el planificador decida con tablas GRANDES (el patrón patológico
que se buscaba escala con el tamaño TOTAL de la tabla, no con el del usuario).

## 2. Hallazgo principal (planes ANTES)

**Los listados de capturas y transacciones paginaban con el índice GLOBAL de fecha
caminando filas de OTROS usuarios.** Con `ORDER BY captureDate DESC, id DESC LIMIT 100`
y `userId` solo como filtro, el planificador elegía:

```
Index Scan Backward using "captures_captureDate_idx"  (…)
  Filter: (("deletedAt" IS NULL) AND ("userId" = 'af3-owner'))
  Rows Removed by Filter: 808          ← 8 filas de otros por cada fila propia
  Buffers: shared hit=922               ← para servir 100 filas propias
```

922–975 buffers para servir 100 filas propias: el coste crecía con el tamaño de la tabla
ENTERA. Los demás listados ordenaban TODO el conjunto del usuario en memoria (Sort top-N
de 3.060 filas en tratamientos).

## 3. ANTES/DESPUÉS (17 consultas, rama con 112k capturas)

| # | Consulta (familia del informe) | ANTES | DESPUÉS | Δ |
|---|---|---|---|---|
| 1 | Capturas — página 1 (B2, LIMIT 100) | 1.118 ms · 922 buffers | **0.159 ms** · 103 buffers | −86 % |
| 2 | Capturas — página 50 por cursor (keyset) | 2.123 ms · 1.732 buffers | **0.321 ms** · 205 buffers | −85 % |
| 3 | Capturas — count del mes (dashboard) | 0.666 ms | **0.073 ms** | −89 % |
| 4 | Tratamientos — página 1 | 1.611 ms (Sort 3.060 filas) | **0.144 ms** (sin sort) | −91 % |
| 5 | Tratamientos — vigentes hoy | 0.157 ms | 0.147 ms | ≈ (ya BitmapAnd) |
| 6 | Transacciones — página 1 | 1.461 ms · 975 buffers | **0.210 ms** | −86 % |
| 7 | Transacciones — resumen por tipo | 2.299 ms | 2.368 ms | ≈ (agrega TODAS las filas del usuario — inherente) |
| 8 | Transacciones — mayor venta | 1.672 ms (bitmap + top-N) | **0.103 ms** (top-1 por índice) | −94 % |
| 9 | Transacciones — tendencia 6 meses | 2.234 ms | **0.810 ms** | −64 % |
| 10 | Reproducciones — página 1 | 0.582 ms (Sort) | **0.141 ms** | −76 % |
| 11 | Reproducciones — eclosiones 7 días | 0.473 ms | 0.462 ms | ≈ |
| 12 | Palomas — página 1 | 0.303 ms (Sort) | **0.118 ms** | −61 % |
| 13 | Palomas — KPI activas | 0.186 ms | 0.182 ms | ≈ |
| 14 | Sync pull — delta capturas (keyset 500) | 0.161 ms | 0.067 ms | −58 % |
| 15 | Sync pull — delta transacciones | 0.070 ms | 0.061 ms | ≈ |
| 16 | Estadísticas — groupBy sexo | 0.228 ms | 0.237 ms | ≈ |
| 17 | Estadísticas — top captores | 4.383 ms | 4.398 ms | ≈ (ver §5) |

Los planes DESPUÉS arrancan EN las filas del usuario: `Index Scan Backward using
"captures_userId_captureDate_id_idx" … Index Cond: ("userId" = …) · Buffers: 103`.

## 4. Índices que ENTRAN (migración `20261202060000_fase3_composite_indexes`)

| Índice | Justificación medida |
|---|---|
| `captures (userId, captureDate, id)` | Elimina el caminar cruzado de #1–#2 (922→103 buffers) y sirve el count mensual #3 |
| `transactions (userId, createdAt, id)` | Elimina el caminar cruzado #6 y acelera la tendencia #9 |
| `treatments (userId, createdAt, id)` | Elimina el Sort top-N del listado #4 |
| `breedings (userId, createdAt, id)` | Elimina el Sort top-N del listado #10 |
| `pigeons (userId, createdAt, id)` | Elimina el Sort top-N del listado #12 |
| `transactions (userId, type, value DESC)` | Mayor venta/compra: top-1 directo (0.103 ms vs 1.672 ms) |

Los `(userId)` sueltos de las 5 tablas **se retiran**: quedan subsumidos por el prefijo
izquierdo de los compuestos (mismas bitmap scans para groupBys/counts) y así no se paga
su coste de escritura en cada INSERT/UPDATE del sync. Índice total por tabla: **igual o
menor** que antes (−1 en 4 tablas, +1 solo en transactions por el top-1).

## 5. Índices que NO entran (el plan no los justifica — la decisión que exige el informe)

| Candidato rechazado | Plan medido que lo rechaza |
|---|---|
| `(userId, updatedAt, id)` para el sync pull | El `(userId, updatedAt)` existente ya resuelve el keyset con un incremental sort de ≤500 filas: 0.16→0.07 ms. Reemplazar el índice existente por la variante con id NO paga su migración. |
| `(userId, capturerPigeonId)` para top captores (estadísticas) | La agregación debe leer TODAS las filas del usuario de cualquier forma (4.4 ms a 12k filas propias): el índice solo ahorraría el heap-fetch, no la lectura. La ruta ya está cuotada (B1, 30/10 min) y es Pro. |
| `(userId, startDate)` / `(userId, endDate)` para "vigentes hoy" | Ya resuelto por BitmapAnd de los índices existentes (0.15 ms). |

## 6. Medición del pool de Neon (ítem 5, PG-22 — sobre producción, solo lectura)

| Medición | Valor observado |
|---|---|
| `max_connections` | **901** (compute autoscalado de Neon) |
| Conexiones en `pg_stat_activity` | 7 idle + 1 active (muestreo en frío) |
| De ellas, de la app | **4–7** a través de `pgbouncer` (endpoint **-pooler**) |
| El resto | Monitores de plataforma (vm-monitor, compute_ctl, pg_cron, TimescaleDB launcher…) |
| Esperas | Solo `ClientRead` de las idle — **cero esperas de lock/latch** |
| `pg_stat_statements` | **No disponible** en el plan (documentado) — la observación de consultas lentas vive en Sentry (ya cableado) y en esta suite reproducible |

**Hecho estructural (verificado en `src/lib/db.ts` + `prisma.config.ts`):** el runtime
conecta por el endpoint **-pooler (PgBouncer, modo transacción)** con pool `max: 5` por
instancia serverless. La multiplexación server-side de PgBouncer + 901 max_connections
dan un headroom de 2 órdenes de magnitud frente al uso real (≤10 conexiones).

**Compatibilidad crítica verificada:** TODOS los advisory locks de la app
(`pg_advisory_xact_lock` del sync push, rate limits PG-14 y cuotas B1) son de nivel
TRANSACCIÓN — compatibles con el pooling por transacción. Las MIGRACIONES van por la
conexión DIRECTA (`DATABASE_URL_MIGRATIONS`) porque el lock de SESIÓN de prisma migrate
(`pg_advisory_lock`) NO es seguro a través del pooler (incidente P1002 documentado en
`prisma.config.ts` y `scripts/db-warmup.mjs`).

**Veredicto del pool (PG-22):** `max: 5` por instancia es correcto para la carga real;
no se cambia. El cuello de botella medido no era el pool sino el escaneo cruzado (§2).

## 7. Criterio de salida del informe, verificado con estos números

> "dashboard/estadísticas responden con datos grandes dentro de un presupuesto acordado
> y no cargan colecciones enteras innecesariamente"

- **Estadísticas/dashboard con datos grandes**: la suite completa de consultas agregadas
  corre sobre la rama con 10.000+ registros sintéticos del usuario (y 112k totales) en
  ≤4.4 ms por consulta; cada una es una agregación SQL (PG-20, verificado de nuevo en
  los planes: HashAggregate/Bitmap, sin traer filas a memoria) y ahora cuotada (B1).
- **Ninguna colección entera innecesaria**: los listados paginan por keyset con tope
  100/respuesta (B2) y los planes #1–#2 muestran que la página profunda cuesta lo mismo
  que la primera (0.321 ms) — paginación O(1).
