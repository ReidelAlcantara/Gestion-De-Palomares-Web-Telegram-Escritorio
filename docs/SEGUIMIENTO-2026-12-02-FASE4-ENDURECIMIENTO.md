# Seguimiento Fase 4 — Endurecimiento, observabilidad y producto (2026-12-02)

> Plan: `docs/plan-fase4-endurecimiento.md` (B0–B6). Base de entrada: `main` en `a79ee51`
> (v4.21.0, cierre de Fase 3). Informe de auditoría §7, ítems 1–9.
> **Estado final: COMPLETADA — B0 ✓ · B1 ✓ (v4.21.1) · B2 ✓ (v4.22.0) · B3 ✓ (v4.22.1) ·
> B4 ✓ (v4.22.2) · B5 ✓ (sin bump) · B6 ✓ (este documento).**

---

## Cadena de bloques (PRs, CI, deploys y evidencias)

| Bloque | PR | Versión | Commit (squash) | CI | Deploy Vercel | Evidencia clave |
|---|---|---|---|---|---|---|
| B0 plan | directo a main | — | `5f01527` | — | — (docs) | plan + corrección previa de autoría (deploy READY del reemplazo) |
| B1 gráficos+compuerta | #18 | 4.21.1 | `da14457` | verde | `dpl_A1CBuRC…` READY | `chart.tsx` eliminado (0 referencias) · compuerta `no-dangerous-html.test.ts` validada en ambos sentidos · decisión CSP style-src documentada en `csp.ts` |
| B2 producto/contrato | #19 | 4.22.0 | `81baabe` | verde (+fix Codex P2 `496f723`) | `dpl_2nuDJot…` READY | `medical-disclaimer.ts` fuente única · `/api` raíz 404 verificado en producción · compuerta `no-generic-api-endpoint.test.ts` · smoke: disclaimer visible en el contrato en producción |
| B3 servidor | #20 | 4.22.1 | `6a3c9c8` | verde (+fix Codex P2 `b2454e1`) | `dpl_8vz4Dmk…` READY | tope duro 10.000 claves + recencia LRU real · 16 filtraciones de logs corregidas · compuerta `verify-logs.mjs` validada en ambos sentidos · tabla de los 5 caches |
| B4 pipeline seguridad | #21 | 4.22.2 | `3af791a` | verde (6 jobs) | `dpl_6nepEde…` READY | gitleaks+OSV+CodeQL+Dependabot+permisos · los 10 hallazgos SAST corregidos · hermeticidad e2e (flake cerrado) · validación rama sintética run `46943199843` (gitleaks FALLA ante secret real) |
| B5 DAST | #23 | — (tests) | `05fa3cc` | verde (6 jobs) | — (tests+docs) | **18/18 DAST contra producción** desde el entorno + **45/45 (smoke+DAST)** run `46945573193` del CI · checklist pentest §2 |
| B6 cierre | directo a main | — | este commit | — | — | este documento + §3 rotación |

### Notas de la cadena

- **CI verde en cada PR** (D6): la suite creció de 923 (entrada) a **946 tests** unitarios + las
  compuertas `verify-sw`, `verify-logs`, `gitleaks`, `osv-scanner` y `codeql` bloqueantes.
- **Deploys**: todos los merges a main desplegaron **READY** (D7) — verificado por bloque con
  smoke propio (`/api/version` = versión del bloque, `/api` 404, `/api/health` db up, y el
  endpoint tocado por el cambio).
- **Autoría D5**: todos los commits con `Reidel Alcantara <reidelalcantarac@gmail.com>` (los
  squash-merge de GitHub quedan firmados por la cuenta del dueño — patrón de las fases 1–3).
- **Hallazgos Codex P2 resueltos en 2 PRs** (2 en #19, 2 en #20) — cada uno corregido antes
  del merge, con respuesta en el hilo.
- **Glitch de plataforma documentado**: en varios pushes el evento `pull_request` no creó el
  run del CI (demoras de ~5–40 min en la entrega del evento). Contención: `workflow_dispatch`
  manual sobre la MISMA cabeza (valida el mismo código) + verificación del run del PR cuando
  llegaba. Ningún merge se hizo sin CI verde sobre la cabeza exacta.

---

## Matriz de verificación real (criterios de salida del informe §7)

| # | Criterio del informe | Verificado | Evidencia |
|---|---|---|---|
| 1 | CSP nonce y reducción de unsafe-inline | ✓ script-src cerrado desde Fase 2 (C2) y re-verificado: smoke diario D6 (`script-src` sin unsafe-inline + nonce + strict-dynamic en 5 rutas públicas). `style-src` = decisión documentada en `csp.ts`/plan §B1 | headers de producción + `dast.spec.ts` D6 |
| 2 | CSP report-only antes de estricto | ✓ completado en Fase 2 (C2): report-only contra producción + observación + flip a enforce | seguimiento Fase 2 |
| 3 | Revisar dangerouslySetInnerHTML | ✓ eliminado de raíz (archivo muerto) + compuerta `no-dangerous-html.test.ts` (ofensor sintético → test rojo) | B1/PR #18 |
| 4 | Revisión veterinaria del catálogo + disclaimer | ✓ disclaimer por contrato (fuente única + respaldo fail-safe + test); paso manual de revisión del CONTENIDO entregado (§1 de pasos-manuales, firma del dueño pendiente) | B2/PR #19 |
| 5 | Eliminar endpoint genérico `/api` o documentar salud | ✓ `/api` raíz 404 (test + compuerta + DAST D2); `/api/health` documentado en DEPLOY.md con tabla de superficie pública acotada | B2/PR #19 |
| 6 | Limitar cache LRU en autenticación | ✓ los 5 caches con tope+TTL (tabla en plan §B3, valores verificados); rateLimitMap con tope duro + recencia LRU real (3 tests) | B3/PR #20 |
| 7 | Revisar todos los logs | ✓ 205 llamadas barridas: 16 filtraciones corregidas (barrido más estricto que el plan: interpolaciones `${…}` incluidas); compuerta `verify-logs.mjs` bloqueante en CI (validada en ambos sentidos) | B3/PR #20 |
| 8 | SAST, secret scanning, npm audit, OSV/Dependabot, permisos Actions | ✓ todo en CI por PR/push: gitleaks (historial completo, allowlist por valor), OSV (política P0-C2), CodeQL SAST (10 hallazgos corregidos, 0 tras los fixes), npm audit (preexistente), Dependabot semanal, permisos mínimos en 4 workflows | B4/PR #21 |
| 9 | Pentest autorizado + pruebas dinámicas con config equivalente a producción | ✓ DAST automatizado 18/18 contra producción (sandbox) + 45/45 smoke+DAST (CI run `46945573193`), resultados documentados; pentest humano = checklist entregado (§2 pasos-manuales, trabajo del dueño) | B5/PR #23 |

**Dictamen del informe (§7):** "pruebas dinámicas con la configuración equivalente a producción
documentadas" — cumplido contra producción real (no staging). La superficie de endurecimiento
(ítems 1–9) queda cerrada con evidencia verificable en este documento.

---

## Versionado de la fase

| Versión | Bloque | Notas |
|---|---|---|
| 4.21.1 | B1 | PATCH (eliminación + compuerta) |
| 4.22.0 | B2 | MINOR (contrato nuevo del catálogo) |
| 4.22.1 | B3 | PATCH (tope + logs + compuerta) |
| 4.22.2 | B4 | PATCH (creció del "sin bump" por los hallazgos SAST) |
| — | B5/B0/B6 | sin bump (tests/docs) |

APK: sin releases en la fase (bloques web/server/tests; la vigente sigue en **4.14.0**).
Cuando el dueño quiera empaquetar: subir `VERSION` en el repo PalomaGest-APK (D3/D8).

---

## Incidencias del camino (registro)

1. **B4, primer run de los jobs nuevos:** gitleaks-action sin `pull-requests: read` → "Resource
   not accessible by integration"; codeql-action sin `actions: read` (status report). Corregido
   con permisos mínimos por job.
2. **B4, segundo run:** gitleaks no autodetecta `.gitleaks.toml` → `GITLEAKS_CONFIG` explícito +
   `GITLEAKS_VERSION: 8.28.0` (su 8.24.3 por defecto aplica la allowlist distinta a la validada).
   CodeQL: formato de config (`paths:` objeto) rompía el parser → `paths-ignore` lista de patrones.
3. **B4, tercer run:** el texto "SAST, secret scanning,…" del CHANGELOG disparaba la regla
   `generic-api-key` de gitleaks (keyword "secret" + entropía del entorno) → reescrito a
   "gitleaks" y rama reescrita en 1 commit (el trigger nunca entró al historial final).
4. **B4, hallazgo CodeQL ×5 pantallas:** ni helper-retorna-URL-validada ni guard-dominando-el-
   sumidero rompían el taint de `js/xss-through-dom` (verificado en 2 corridas) → `encodeURI`
   (escape de meta-caracteres) es el sanitizer reconocido y la mitigación exacta.
5. **B4, flake del job e2e-flows:** `buildAuthCompleteUrl` caía al dominio de producción quemado
   → el CI navegaba a gestiondepalomares.cu real (no hermético) y el test corría en carrera con
   la limpieza de query de la página real. Fix: origen actual + captura por `framenavigated`.
   Diff de app CERO entre el run verde y el rojo (solo CHANGELOG/ci.yml) — evidencia de flake.
6. **Glitch del evento `pull_request`** (ver Notas de la cadena): runs retardados/omitidos por la
   plataforma en varios pushes; mitigado con dispatch manual del mismo head.
7. **Validación de rama sintética** (PR #22, cerrado sin merge): run `46943199843` — gitleaks
   FALLA con el token sintético mientras el resto queda verde: el pipeline detecta secrets
   reales. Rama borrada.

---

## Pasos manuales pendientes del dueño (docs/fase4-pasos-manuales.md)

- §1 — **Revisión veterinaria del contenido del catálogo** (ítem 4): repaso profesional,
  correcciones y firma con fecha.
- §2 — **Pentest autorizado** (ítem 9): contratación/ejecución con cuentas de prueba, canal de
  hallazgos y firma.
- §3 — **Rotación de credenciales** (compromiso D9 al cierre de fases 3–4): checklist paso a
  paso (abajo).

## Rotación de credenciales — checklist (D9)

> Al cierre de TODO el trabajo de fases (3–4) el compromiso del repo (AGENTS.md §D9) es rotar
> los TRES tokens facilitados. Orden recomendado (cada paso deja el sistema operativo):

1. **GitHub (PAT):** Settings → Developer settings → Personal access tokens → Generate new
   token (mismo scope: repo + workflow). Después: actualizar los places donde se use el PAT
   (ningún secret de CI lo usa — los workflows usan `GITHUB_TOKEN` propio; el PAT es solo del
   flujo de desarrollo). Revocar el viejo tras verificar push/PR normales.
2. **Vercel:** Settings → Tokens → Create (scope del proyecto
   `gestion-de-palomares-web-telegram-escritorio`). Verificar un deploy manual (o cualquier
   merge) con el nuevo token; revocar el viejo. (El "Protection Bypass" fue revocado ya en
   Fase 3.)
3. **Neon:** Console → Settings → API keys → regenerar. La conexión de la app usa la DATABASE_URL
   de Vercel (connection string de la rama main), NO el API key de Neon: verificar backups
   (`neon-backup.yml` usa `NEON_DATABASE_URL`) y tests de lectura con la nueva URL si cambia.
4. **Verificación post-rotación:** CI verde en un PR cualquiera + deploy READY en Vercel +
   backup semanal de Neon completando + `gitleaks` verde (los tokens viejos jamás entraron al
   repo: verificado en B4 — 0 secrets reales en el historial).

---

## Criterio de cierre de la fase

La Fase 4 queda **COMPLETADA**: los 9 ítems del informe §7 con evidencia verificable, la suite
de compuertas permanentes protege contra regresiones (dangerouslySetInnerHTML, logs con
identificadores, /api genérico, secret scanning, SAST, OSV, dependencias, DAST diario) y los
únicos pendientes son explícitamente manuales (revisión veterinaria, pentest, rotación) con
checklist entregado.
