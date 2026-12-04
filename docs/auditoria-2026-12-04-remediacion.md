# Remediación de la auditoría 4.24.0 + Fase 0 offline — v4.25.0

**Fecha:** 4 de diciembre de 2026
**Entrada:** dos informes externos sobre el ZIP 4.24.0:

1. `AUDITORIA-COMPARATIVA-PALOMAGEST-4.24.0-2026-12-04.md` — comparativa contra los
   hallazgos PG-01..PG-30 y N-01..N-05, con nuevos hallazgos N-06..N-12.
2. `INFORME-OFFLINE-FIRST-PALOMAGEST-4.24.0-2026-12-04.md` — viabilidad y plan por
   fases (Fase 0..Fase 5) del modo Offline-First.

**Qué implementa esta versión:** los P0 de ambos informes (ítems 1–5 del plan de
remediación de la auditoría + Fase 0 completa del informe offline) más las victimas
rápidas P1/P2 (N-06, N-08, N-09, N-10). 54 tests de regresión nuevos (1027 en total).

---

## 1. Estado de los hallazgos tras v4.25.0

| ID | Hallazgo (auditoría) | Estado | Corrección |
|---|---|---|---|
| N-02 / PG-03 | `register-chick` superaba la cuota total de palomas | **Corregido** | Reserva de `chicks.length` cupos DENTRO de la transacción, bajo el candado por usuario (`acquireUserQuotaLock` + `reserveFreeTierQuotaInTx`). Rechazo atómico (402, cero filas). |
| N-03 | `liveCounts` consumía cupo de ops fallidas | **Corregido** | `BatchQuotaTracker` (`src/lib/push-quota.ts`): `release()` devuelve el cupo cuando la op termina `error`/`conflict`. |
| N-04 / PG-03 | TOCTOU en guards de cuota REST | **Corregido** | Candado `user-quota:<userId>` COMPARTIDO (REST + sync + register-chick); las 6 creaciones REST corren en `$transaction` con candado + reserva. |
| N-07 | Premiación duplicable por concurrencia | **Corregido** | Tabla `ranking_award_claims` (`periodKey` UNIQUE) reclamada DENTRO de la transacción que acredita; P2002 → rollback → 409. Guardia legacy por `reason` conservada. |
| N-08 | Empates de ranking sin regla | **Corregido** | `src/lib/ranking-ties.ts`: competition ranking (puesto compartido, premio compartido) + desempate determinista solo para el orden de listado. Aplicada a `/api/rankings` y `/api/rankings/award`. |
| N-11 | Canje de JWT legacy reutilizable | **Corregido** | Tabla `legacy_jwt_redeems` (hash SHA-256 UNIQUE del token) escrita en la MISMA transacción que crea la sesión (`createSession` acepta cliente tx). Segundo canje → 401. |
| N-12 / N-05 | Secreto JWT fail-open + placeholder faltante en la lista | **Corregido (código)** | `validateSessionSecret()`: en runtime de producción, ausente/placeholder/corto → FATAL. La lista cubre los placeholders REALES de `.env.example`, `DEPLOY.md` e `INSTRUCCIONES-INSTALACION.md`. La rotación del VALOR en Vercel queda como paso manual (ver §3). |
| N-06 / OFF-10 | `fetchAllPages` truncado silencioso | **Corregido** | `ListTruncatedError` al cortar el guard con cursor pendiente; nunca se devuelve un parcial como completo. |
| N-09 | `.env.example` con 1000 CUP | **Corregido** | 500 CUP + test de paridad `pricing.test.ts` (detecta deriva futura). |
| N-10 / PG-23 | Parseo de body sin límite de bytes | **Corregido** | `src/lib/body-limit.ts` (`readJsonWithByteLimit`): tope por stream con o sin `Content-Length`, aplicado en import (25 MB) y upload. |

| ID | Hallazgo (informe offline) | Estado | Corrección |
|---|---|---|---|
| OFF-01 | Logout borraba operaciones pendientes | **Corregido** | `logout()` ya no limpia nada; `useLogoutGuard` ofrece sincronizar/conservar/descartar; destrucción solo explícita (`purgeLocalAccountData`). |
| OF-15 / OF-16 | Pérdida al cerrar sesión / aislamiento entre cuentas | **Corregido** | Cuarentena `quarantine:<userKey>`: el cambio de cuenta limpia el espejo siempre y preserva outbox+DLQ del saliente hasta su regreso. |
| OFF-02 | Outbox y espejo no atómicos | **Corregido** | `LocalStore.commitMutation(op, projection)` — UNA transacción Dexie. |
| OFF-03 | Pull pisaba ediciones pendientes / diff contra espejo sobrescrito | **Corregido** | `baseSnapshot` en el outbox; el pull salta filas con ops pendientes (vivas y tumbas); `captureLocalState` construye el diff desde `baseSnapshot + op.data`. |
| OFF-09 | Pull incompleto reportado como éxito | **Corregido** | `pullAll` → `{complete}`; `fullSync` marca `lastResult: 'partial'` y continúa desde el cursor guardado en el próximo ciclo. |
| Fase 0, ítem 5 | Proyección local al arranque | **Corregido** | `rebuildPendingProjection()` al inicio de cada ciclo (invariante: toda op pendiente es visible). |

## 2. Cambios de esquema (migración `20261204080000_ranking_award_claim_legacy_jwt_redeem`)

- `ranking_award_claims`: `id`, `periodKey` UNIQUE, `awardedBy`, `awardedAt`, `summary`.
- `legacy_jwt_redeems`: `id`, `tokenHash` UNIQUE, `userId`, `redeemedAt` (+ índice por usuario).
- Ambas sin FK (mismo criterio que `step_up_challenges`/`session_link_codes`): filas de
  auditoría/anti-replay que no deben frenar el borrado de un usuario.

## 3. Pasos manuales pendientes (no automatizables desde el repo)

1. **Rotar `AUTH_JWT_SECRET` en Vercel** a un valor aleatorio independiente de
   `LICENSE_SECRET_SEED` (32+ chars). Verificado el 04-12-2026 vía API: la variable
   EXISTE en producción (fail-closed seguro de desplegar), pero su valor no es legible
   desde la API — la rotación queda como decisión del dueño (impacto: invalida el canje
   de JWT legacy aún no consumidos; los usuarios afectados simplemente inician sesión
   de nuevo). Actualizar `docs/fase4-pasos-manuales.md` al ejecutarla.
2. **Pruebas de concurrencia contra PostgreSQL real** (los tests nuevos cubren la
   lógica con mocks; la serialización real del advisory lock compartido conviene
   demostrarla en staging con dos clientes): dos POST simultáneos con 1 cupo, dos
   premiaciones simultáneas del mismo período, doble canje del mismo JWT.
3. **Corregir el typo del CI**: `.github/workflows/ci.yml` líneas 26 y 28 dicen
   `branches: ain]` (debería ser `[main]`) desde la creación del workflow. GitHub
   ignora el patrón inválido y el CI corre igual (verificado: corre en PRs y pushes
   a main), pero conviene repararlo manualmente para no depender de ese
   comportamiento. Este entorno no permite modificar workflows.
4. **Verificar el header CSP de producción tras el deploy** (ya verificado
   `CSP_MODE=enforce` en las variables; mantener evidencia del header vivo).
5. Checklist permanente de `docs/fase4-pasos-manuales.md`: revisión veterinaria,
   pentest autorizado y rotación de tokens (GitHub/Vercel/Neon) al cierre de fases.

## 4. Fases siguientes (informe offline — fuera del alcance de v4.25.0)

- **Fase 1 (P1):** lectura offline del perfil completo del ejemplar
  (`getPigeonProfileBundle` desde Dexie), dashboard y estadísticas locales
  (`computeDashboard`/`computeStatistics`), estados de frescura en pantallas.
- **Fase 2 (P1):** `media_outbox` con Blob/checksum para fotos offline y
  recordatorios locales de tratamientos con reconciliación.
- **Fase 3 (P1/P2):** app shell PWA completo con precache controlado y
  `navigator.storage.persist()`.
- **Fase 4 (P1/P2):** paginación incremental a IndexedDB (sustituye el límite de
  10.000 filas del guard por sincronización por páginas con checkpoints),
  estrategia de conflicto por campos, backoff/jitter.
- **Fase 5 (P2):** evaluación de SQLite nativo y WorkManager (solo tras validar
  el flujo con Dexie).
- **P2 auditoría restantes:** exportación streaming/por job, límites a rutas
  anidadas, rate limiting global persistente en endpoints sensibles.

## 5. Evidencias de la verificación en producción (04-12-2026, API de Vercel)

- `AUTH_JWT_SECRET`: presente (production+preview, encrypted).
- `CSP_MODE`: `enforce` (production).
- `MANUAL_PAYMENT_PRICE_CUP`: `500` (production).
- Header CSP en vivo de `gestiondepalomares.cu`: nonce por request, sin
  `unsafe-inline` en `script-src` (coincide con la política enforce).

## 6. Nota sobre paridad de cuota en capturas y compras

El camino de sync ya reservaba solo el cupo de CAPTURA (la paloma auto-creada es
efecto secundario del registro) y el REST hacía lo mismo con el conteo suelto. v4.25.0
mantiene esa paridad (se reserva `capture`/`transaction` respectivamente) pero ahora
de forma atómica. Si el dueño decide que la paloma capturada/comprada debe consumir
TAMBIÉN cupo de paloma, es un cambio de producto a consensuar (no un defecto de esta
remediación).
