# V5 · Fase H «Telemetría y cierre» (P7) — v5.0.0

> **Estado: COMPLETADA (2026-12-20).** Última fase del plan V5: pilar P7
> (telemetría e integraciones) + sello de lanzamiento 5.0.0. Este documento
> registra qué se construyó, dónde vive cada pieza y las decisiones de
> diseño que gobiernan el pilar.

## Qué trae la fase

| Función (plan V5) | Entregado | Dónde |
|---|---|---|
| P7-2 GPX/KML | Pistas GPS importadas con resumen deportivo y re-export byte a byte | `GpsTrack` + pestaña **Telemetría** de Capturas |
| P7-1 API v1 | Tokens personales (Pro) + API de solo lectura documentada | `ApiToken` + **API e integraciones** en Configuración + `docs/API-V1.md` |
| P7-3 Export CSV | Palomas y capturas a CSV para Excel (BOM, «;», coma decimal) | `/api/export/csv` + sección en Configuración |
| P7-4 Chip/RFID | Campo opcional del ejemplar, búsqueda, API v1 y CSV | `Pigeon.chipCode` + whitelist del sync |
| Cierre | Tour V5 (lámina del copiloto + descripciones V5), landing del lanzamiento | `tour-content.ts`, `LandingScreen.tsx` |

## Reglas de negocio del pilar (innegociables)

1. **La API v1 es de solo lectura.** Los datos del palomar entran por la app
   con sus reglas; una superficie pública de escritura exige otra auditoría.
   Los tokens miden uso SIN registrar endpoints ni parámetros (no-PII).
2. **El token viaja una vez.** La creación devuelve el valor completo UNA
   sola vez; la BD guarda el SHA-256 y el listado solo muestra el prefijo.
   Revocación fail-closed por fila (exigida `revokedAt NULL` en cada
   autenticación) — corte inmediato sin ventana de gracia.
3. **La pista se resume con el motor puro.** `gpx-core.ts` (compartido
   cliente-servidor) calcula distancia haversine/duración/desnivel — el
   número que ve el usuario es el que se persiste (cero deriva). El archivo
   ORIGINAL se guarda comprimido (gzip+base64) en UNA columna y se re-exporta
   byte a byte: el XML crudo jamás ocupa filas relacionales.
4. **Topes explícitos**: 1,5 MB y 20.000 puntos por pista; 5 tokens activos;
   120 peticiones/10 min por token (persistida, exacta entre instancias);
   200 filas máximas por página de la API v1 (la regla global del repo).
5. **Funciones online declaradas**: telemetría y tokens necesitan red (aviso
   honesto en la UI); el chip del ejemplar, en cambio, es offline-first como
   el resto del ejemplar (whitelist del sync push con la misma validación
   ≤64 del REST en el resolver).
6. **Compatibilidad**: `chipCode` sin unicidad forzada (los espacios de
   códigos de chip no son globales; un unique inventaría conflictos falsos);
   se consulta por índice `(userId, chipCode)`.

## Decisión documentada: «GPX comprimidos fuera de la BD relacional»

El plan original contemplaba guardar los GPX comprimidos fuera de la BD
relacional (blob externo). El despliegue actual (Vercel Hobby, sin
almacenamiento de objetos configurado) no tiene blob: la adaptación de esta
fase guarda el archivo **comprimido (gzip+base64) en una sola columna de
bytes** de `gps_tracks` — el resumen deportivo es lo relacional y
consultable; el XML crudo no se descompone en filas ni viaja en listados
(`select` sin `contentCompressed`). Límite duro de 1,5 MB por archivo. Si
mañana se configura blob, la columna es trivial de migrar (descomprimir →
subir → dejar la huella).

## Monetización

- **Free**: 2 pistas GPS (borrar libera el cupo); chip/RFID para todos.
- **Pro**: API v1 (tokens), pistas ilimitadas, CSV (misma compuerta `export`
  del respaldo completo).

## Migración

`20261220120000_v5_fase_h_telemetria` — aditiva y reversible: columna
`pigeons.chipCode` (+ índice `(userId, chipCode)`), tablas `api_tokens`
(hash unique + prefijo + uso + revocación) y `gps_tracks` (resumen +
contenido comprimido), FKs con cascade. Generada con
`prisma migrate diff --from-schema <esquema 4.33 exacto de git> --to-schema
<esquema 5.0>` — deriva CERO contra el esquema por construcción (misma
técnica de las fases B–F). Reversibilidad: DROP de lo añadido restaura el
esquema 4.33 exacto.

## Archivos de referencia

- Núcleo puro (cliente-seguro): `src/lib/gpx-core.ts` · `src/lib/csv-export.ts`
- Compuerta v1: `src/lib/api-v1.ts` · tokens: `src/lib/api-tokens.ts`
- Consulta BD + compresión: `src/lib/tracks.ts`
- Rutas: `/api/tokens` (+`[id]`) · `/api/v1/pigeons` (+`[id]`) · `/api/v1/captures` ·
  `/api/tracks` (+`[id]`, `[id]/gpx`) · `/api/export/csv`
- UI: pestaña Telemetría (`TelemetriaPanel`), `ApiTokensSection`,
  `CsvExportSection`, chip en `AddPigeonForm`/perfil
- Pruebas: `gpx-core.test.ts`, `api-tokens.test.ts`, `api-v1-auth.test.ts`,
  `csv-export.test.ts`, `route.test.ts` de tokens/tracks y las tres rutas
  nuevas sumadas al barrido `license-guard-routes.test.ts`
