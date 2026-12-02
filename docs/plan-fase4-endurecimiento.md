# Plan Fase 4 — Endurecimiento, observabilidad y producto (informe de auditoría §7, ítems 1–9)

> **Base:** `main` en `a79ee51` (v4.21.0) — cierre de la Fase 3 con la autoría D5 corregida
> (el commit original `1c99c2e` se empujó con firma automatizada `z@container` y su deploy quedó
> **BLOCKED** en Vercel, exactamente el riesgo documentado en AGENTS.md §D5; se reescribió con
> identidad `Reidel Alcantara <reidelalcantarac@gmail.com>` y el deploy del reemplazo salió
> **READY**, producción sin cambios de contenido).
>
> **Estado: COMPLETADA (2026-12-02) — B0 ✓ · B1 ✓ (v4.21.1, PR #18) · B2 ✓ (v4.22.0, PR #19,
> deploy READY + smoke verde) · B3 ✓ (v4.22.1, PR #20, deploy READY + smoke) · B4 ✓ (v4.22.2,
> PR #21, deploy READY + smoke + validación de rama sintética run 46943199843) · B5 ✓ (PR #23,
> DAST 18/18 contra producción) · B6 ✓ (seguimiento + matriz + §3 rotación). Cierre documentado
> en docs/SEGUIMIENTO-2026-12-02-FASE4-ENDURECIMIENTO.md.**
>
> **Criterio de salida del informe (§7 dictamen):** pruebas dinámicas con la configuración
> equivalente a producción documentadas; superficie de endurecimiento cerrada con evidencia.

## Estado de entrada (qué ya estaba hecho antes de esta fase)

| Ítem del informe | Estado a v4.21.0 | Evidencia | Bloque |
|---|---|---|---|
| 1. CSP con nonce y reducción de `unsafe-inline` | 🟡 **script-src cerrado en Fase 2 (C2, v4.16.0)**: nonce por respuesta + `strict-dynamic`, sin `unsafe-inline` en script-src, **enforce verificado contra producción** (header del 2026-12-02). `style-src` mantiene `'unsafe-inline'` como deuda documentada y deliberada (plan fase 2 §3.2.4: Next no estampa nonce en estilos y los atributos `style=` de Radix/UI no admiten nonce — el riesgo de CSS inyectado no ejecuta código; el hallazgo PG-12 siempre fue script-src). | `src/lib/csp.ts:87-107`, `curl -I` producción | B1 (verificación + decisión documentada; sin cambio de política) |
| 2. CSP/report-only inicial y análisis de violaciones antes de estricto | ✅ **completo en Fase 2 (C2)**: fase report-only contra producción + observación con Playwright (`securitypolicyviolation`) + flip a `CSP_MODE=enforce` cuando las violaciones fueron 0. | seguimiento Fase 2, dpl_HoLQb (preview enforce) + header de producción | — (se re-verifica en el smoke) |
| 3. Revisar `dangerouslySetInnerHTML` de gráficos | 🟡 `chart.tsx` (wrapper shadcn/recharts) saneado en v4.9.0 (PG-13: claves `[A-Za-z0-9_-]`, colores validados) **pero `ChartContainer` tiene 0 referencias en la app** — código muerto que carga el ÚNICO `dangerouslySetInnerHTML` de `src/`; las pantallas pintan Recharts directamente. | `grep -r 'ui/chart' src/` → 0; `grep dangerouslySetInnerHTML src/` → 1 | **B1** (eliminar + compuerta) |
| 4. Revisión veterinaria del catálogo médico y disclaimer | 🟡 El disclaimer visible YA existe en `AddTreatmentForm` ("orientativo… no sustituye el diagnóstico ni la prescripción de un veterinario"), pero el **contrato del endpoint** `/api/treatments/medical-knowledge` no lo lleva (un consumidor futuro no lo vería) y la revisión profesional del contenido no está formalizada. | `AddTreatmentForm.tsx:361-364`; `medical-knowledge/route.ts` (DISEASES/MEDICATIONS sin disclaimer en la respuesta) | **B2** (contrato + paso manual documentado) |
| 5. Eliminar endpoint genérico `/api` o documentar endpoint de salud | 🟡 No existe ruta `src/app/api/route.ts` (el `/api` raíz ya es 404). `/api/health` existe desde P1-15 (ping a Neon, público a propósito) pero su rol de endpoint de salud no está documentado en `docs/`. | `src/app/api/health/route.ts` | **B2** (documentar + test de contrato) |
| 6. Limitar el cache LRU en autenticación | 🟡 sessionCache LRU 2000 + TTL 60 s ✓; seenNonces poda ≥1000 + TTL 24 h ✓; txQueryCache poda ≥500 + TTL 10 s ✓; guardCache poda ≥1000 + TTL ✓; **rateLimitMap (el fallback en memoria de PG-14 y el limitador de bajo riesgo): limpieza periódica cada 5 min SIN tope duro** — una ráfaga de IPs únicas puede crecerlo sin límite dentro de la ventana. | `rate-limit.ts:25-40` (única sin tope); resto en `session.ts`, `qvapay.ts`, `license-guard.ts` | **B3** |
| 7. Revisar todos los logs (tokens, initData, datos de usuarios, observaciones médicas, payloads de pago) | 🟡 Barrido de los 205 `console.*` de `src/` (174 error + 19 warn + 12 log): la mayoría loguea solo el objeto `error` o mensajes seguros. **5 filtran identificadores**: `export-stepup.ts` ×3 (userId), webhook de Telegram (chargeId), webhook de QvaPay ×2 (transactionUuid, user.id). Falta la compuerta que impida reintroducirlos. | tabla del barrido en §B3 | **B3** |
| 8. SAST, secret scanning, npm audit, OSV/Dependabot y permisos de GitHub Actions | 🟡 `npm audit --omit=dev --audit-level=high` YA es bloqueante en CI. Sin gitleaks, sin escaneo OSV, sin Dependabot, sin SAST; **solo `health-monitor.yml` declara `permissions`** (ci.yml, neon-backup.yml y notifications-cron.yml corren con los permisos por defecto del token). | `.github/workflows/ci.yml:60-61`; grep permissions | **B4** |
| 9. Pentest autorizado sobre staging y pruebas DAST con cuentas de prueba | ❌ pendiente. La suite diaria ya valida regresión no autenticada (401s, headers, rutas públicas); falta un barrido DAST explícito (rutas sensibles, métodos, cookies de sesión, tope de rate-limit) con resultados documentados, y el pentest autorizado con cuentas de prueba es trabajo humano. | `tests/e2e/smoke.spec.ts` (26/26) | **B5** (DAST automatizado) + paso manual |

---

## B0 — Plan (este documento) · sin versión

Commit directo de documentación a `main` (sin bump, D3), con identidad D5. El deploy del
commit de cierre de Fase 3 corregido (`a79ee51`) ya salió READY — evidencia de que la
cadena de autoría quedó restaurada.

## B1 — Gráficos sin HTML crudo + verificación CSP (ítems 3 + 1) · v4.21.1

**Riesgo que cierra:** el único `dangerouslySetInnerHTML` del código viaja en un componente
muerto (`ui/chart.tsx`, 0 referencias) — eliminarlo de raíz es más seguro que sanearlo; y la
deuda de `style-src 'unsafe-inline'` queda fijada como decisión documentada y verificada
(no un olvido).

- `src/components/ui/chart.tsx`: **eliminar el archivo** (código muerto verificado: 0
  referencias a `ui/chart`; las pantallas importan Recharts directamente). `recharts` NO se
  retira de `package.json` (lo usa `EstadisticasScreen`).
- **Compuerta permanente:** test `no-dangerous-html.test.ts` que recorre `src/` y falla si
  cualquier `.ts/.tsx` (fuera de tests) contiene `dangerouslySetInnerHTML` — el mecanismo no
  puede volver a entrar desapercibido (siguiendo el patrón de compuertas de `verify-sw.mjs`,
  pero como test de la suite para que corra en cada PR).
- **Ítem 1 (verificación + decisión):** evidencia del header de producción (script-src sin
  `unsafe-inline`, nonce + strict-dynamic) referenciada aquí; la decisión de mantener
  `style-src 'unsafe-inline'` queda registrada con su justificación técnica (Next no estampa
  nonce en `<style>`/`style=`; los atributos no admiten nonce; el riesgo de CSS no ejecuta
  script) — documentado en `csp.ts` y en este plan.
- **Pruebas:** la compuerta nueva + suite completa (el borrado no puede romper nada: 0
  referencias; `tsc` lo demuestra).

**Aceptación B1:** `grep -r dangerouslySetInnerHTML src/` → 0; el test de compuerta falla si
se reintroduce; producción sigue sirviendo CSP enforce con script-src sin `unsafe-inline`.

## B2 — Producto: disclaimer del catálogo médico en el contrato + salud documentada (ítems 4 + 5) · v4.22.0

**Riesgo que cierra:** el aviso veterinario depende de que el consumidor recuerde pintarlo
(hoy solo vive en el formulario); el rol del endpoint de salud vive solo en un comentario.

- `/api/treatments/medical-knowledge`: la respuesta incorpora **`disclaimer`** (texto único
  definido en el propio route, la misma advertencia visible del formulario) — el contrato
  lleva el aviso y `AddTreatmentForm` muestra el texto que llega del servidor (fuente única;
  si el endpoint no está disponible, el texto local de respaldo se mantiene).
- **Test de contrato:** el endpoint responde `disclaimer` no vacío con mención explícita a
  veterinario; el formulario lo renderiza.
- **Ítem 5:** documentar en `docs/DEPLOY.md` la tabla de endpoints operativos públicos
  (`/api/health` = salud con ping a Neon — público a propósito; `/api/version`; `/api/release`
  fail-closed) + test de contrato: `/api` raíz → 404 (no existe endpoint genérico, decisión
  explícita del informe).
- **Paso manual del dueño (revisión veterinaria del CONTENIDO):** checklist en
  `docs/fase4-pasos-manuales.md` — repaso profesional del catálogo (enfermedades/dosis),
  aprobación o corrección de entradas, y firma de la revisión con fecha.

**Aceptación B2:** cualquier consumidor del catálogo recibe el disclaimer por contrato;
`/api/health` documentado y con test; `/api` raíz 404 verificado.

## B3 — Endurecimiento de servidor: tope del cache de rate-limit + logs sin datos sensibles (ítems 6 + 7) · v4.22.1

**Riesgo que cierra:** crecimiento no acotado de `rateLimitMap` bajo ráfagas (ítem 6) y
filtración de identificadores de usuario/pago a los logs de Vercel (ítem 7).

**Estado: COMPLETADO (v4.22.1, PR #20).** Barrido real más estricto que el plan: encontró
**16** filtraciones (no las 5 documentadas) — el análisis de argumentos con interpolaciones
`${...}` detectó template literals que un grep ingenuo enmascara.

- **Ítem 6 ✓:** `rate-limit.ts` gana **tope duro** (`RATE_LIMIT_MAX_KEYS = 10.000`, exportado
  para los tests): al insertar una clave nueva con el mapa lleno se purgan las expiradas y,
  si sigue lleno, se expulsa la clave más antigua (mismo contrato LRU del sessionCache) — el
  limitador JAMÁS se convierte en el vector de agotamiento que protege. Contrato documentado:
  expulsar RELAJA el tope de esa clave (su ventana se reinicia) pero acota la memoria.
  Tests del tope (2) con evidencia conductual: clave expulsada reinicia ventana; la última
  mantiene contador; purga de expiradas ANTES de expulsar vivas.
- **Ítem 7 ✓ (barrido de las 16):** además de las 5 del plan (export-stepup userId ×6 en
  realidad, telegram chargeId ×2, qvapay transactionUuid + user.id), el barrido encontró y
  corrigió: `license/qvapay-payment/status` (interpolación de `userId`/`tx.remoteId` en
  template literal + log posterior con userId), `webhooks/telegram` (`target.user.id`),
  `statistics/monthly-snapshot` (`user.id`) y `telegram-notify` (volcado de 300 chars del
  cuerpo de la API de Telegram — puede ecoar chat_ids y contenido). Los eventos quedan para
  trazabilidad; los identificadores no viajan a los logs.
- **Compuerta permanente ✓:** `scripts/verify-logs.mjs` — barrido estático BLOQUEANTE en CI
  (patrón `verify-sw.mjs`): ningún `console.*` en `src/` (fuera de tests) puede registrar
  identificadores sensibles (`userId`, `user.id`, `initData`, `init_data`, `token`, `secret`,
  `password`, `payload`, `body`, `chargeId`, `transactionUuid`, `remoteId`, `telegramId`,
  `credential`, `observaciones`…). Analiza argumentos con paréntesis balanceados, quita
  literales de cadena y CONSERVA las interpolaciones `${...}` (el texto plano es mensaje,
  la interpolación es valor real en runtime). **Validada en ambos sentidos**: pasa contra
  v4.22.1 (205 llamadas, 0 sensibles) y FALLA ante un ofensor sintético (3 detecciones:
  userId y chargeId como argumentos + userId interpolado).
- **Inventario de caches en memoria (tabla de cierre, ítem 6):**

| Cache | Archivo | Tope duro | TTL | Notas |
|---|---|---|---|---|
| sessionCache | `session.ts` | 2.000 entradas | 60 s | LRU real (borrar+reinsertar refresca recencia); tokenHash → userId |
| seenNonces | `qvapay.ts` | poda al exceder 1.000 | 24 h (`INIT_DATA_MAX_AGE`) | anti-replay del init_data de QvaPay |
| txQueryCache | `qvapay.ts` | poda al exceder 500 | 10 s | estado de transacciones QvaPay |
| guardCache | `license-guard.ts` | 1.000 entradas | 5 min con licencia / 60 s sin | licencia verificada por userId |
| rateLimitMap | `rate-limit.ts` | **10.000 claves (nuevo, v4.22.1)** | ventana del limitador | purga de expiradas + expulsión de la más antigua |

**Aceptación B3:** el mapa de rate-limit jamás supera el tope aunque entren millones de
claves (test); ningún log de servidor lleva identificadores de usuario/pago; la compuerta
falloja en CI si alguien reintroduce uno.

## B4 — Pipeline de seguridad en CI: secret scanning + OSV + SAST + permisos mínimos (ítem 8) · v4.22.2 (creció del "sin bump" por hallazgos reales)

**Riesgo que cierra:** un secret que entre al repo se detecta en el PR (no cuando ya está
quemado en el historial), las dependencias se revisan contra OSV además de `npm audit`, y el
`GITHUB_TOKEN` de los workflows tiene permisos mínimos.

**Estado: COMPLETADO (PR #21, v4.22.2).** El plan estimaba "sin bump (infraestructura)"; el SAST
nuevo encontró **10 hallazgos reales de código** que se corrigen en el mismo PR → PATCH (D3).
Validaciones empíricas de esta fase:

- **Barrido gitleaks LOCAL contra el historial completo (355 commits) ANTES de engancharlo:**
  9 hallazgos, TODOS falsos positivos sintéticos verificados uno a uno (6 valores únicos:
  fixtures `legacy.jwt.b4`, `e2e.jwt.sesion-de-prueba`, `e2e-fake-google-id-token`,
  `token-de-sesion-en-bearer`, placeholders de docs/env.example `tu-semilla-*` ×2,
  `cron-secret-aleatorio-123456`, y el JWT `….invalid-signature` del simulador). **Cero
  secrets reales en el historial** — evidencia registrada aquí.
- **`.gitleaks.toml` con allowlist por VALOR (no por ruta):** un secret REAL en un test o doc
  SIGUE detectándose. Validado en ambos sentidos: el historial actual pasa (0 leaks) y un
  `ghp_` sintético de alta entropía en un archivo de código es detectado (regla `github-pat`).
  Detalle verificado: el archivo de config DEBE llamarse `.gitleaks.toml` (con punto); el
  nombre sin punto NO se detecta.
- **OSV contra el lockfile real (binario v2.7.1):** 20 vulnerabilidades actuales — 19 en
  dependencias DEV (`tar` 7.5.22 ×17, `ws` 8.21.3 ×1) y 1 moderada en producción
  (`terser` 5.51.2, CVSS 5.3). TODAS dentro de la política P0-C2 documentada (cortan solo
  alta/crítica en producción). El job bloquea con ese MISMO criterio (severidad GHSA
  HIGH/CRITICAL en prod) — base OSV.dev además del `npm audit` del job quality.
- **Permisos least-privilege** en los 4 workflows: `ci.yml` → `contents: read`;
  `neon-backup.yml` y `notifications-cron.yml` → `contents: none` (no hacen checkout);
  `health-monitor.yml` ya tenía `contents: none`.
- **Secret scanning:** job `gitleaks` en `ci.yml` (gitleaks/gitleaks-action@v3, checkout
  fetch-depth: 0 para el historial completo) — corre en cada push/PR.
- **OSV:** job `osv-scanner` (binario de release fija sobre el lockfile + filtro P0-C2 +
  reporte como artifact) — además de `npm audit`.
- **SAST:** job CodeQL (`github/codeql-action@v3` con `upload: false` para no depender de
  GitHub Advanced Security en repo privado) sobre JS/TS; el SARIF queda como artifact y el
  job falla si hay alertas de severidad error.
- **Dependabot:** `.github/dependabot.yml` (ecosistemas npm + github-actions, semanal
  lunes 09:00 UTC, grupos de minor/patch, sin auto-merge — regla D5/D6 del repo: el dueño
  revisa y mergea con bump de versión según D3).
- **SAST (CodeQL): los 10 hallazgos de severidad error corregidos de verdad (ninguno
  silenciado salvo el harness de dev):** `js/polynomial-redos` en /api/upload DELETE (regex
  polinómica de extracción del public_id → función pura lineal `cloudinaryPublicIdFromUrl`
  con techo de 2.000 chars y tests de paridad); `js/xss-through-dom` ×5 en pantallas (img src
  con URLs de datos de usuario → componente `ui/SafeImage` con allowlist de esquema +
  `encodeURI` del valor — empírico en 3 corridas: ni el helper que retorna la URL validada
  NI el guard dominando el sumidero rompen el taint de esta query; el escape de
  meta-caracteres (encodeURI) es el sanitizer reconocido y la mitigación exacta); `js/clear-text-logging` ×2 en capture-guide-screens.mjs
  (logueaba textos del DOM → solo veredicto booleano + conteo); `js/xss` +
  redirección no validada en qvapay-sim/index.html (harness LOCAL nunca desplegado: esquema
  http(s) validado en el propio archivo + exclusión DOCUMENTADA del SAST para ese único
  archivo — verificación 2026-12-02: el SARIF de la primera corrida traía 0 resultados tras
  los fixes). Nota de corrida: codeql-action requiere `actions: read` para su status report
  (GET /actions/runs/{id}) y gitleaks-action `pull-requests: read` para enumerar los commits
  del PR (hallazgos del primer run, corregidos).
- **Hermeticidad e2e (hallazgo del flake del job e2e-flows en el propio PR #21):**
  `buildAuthCompleteUrl` caía al dominio de producción quemado sin env — el CI navegaba a
  gestiondepalomares.cu real y el test corría contra la limpieza de query de la página de
  producción (diff de app CERO entre el run verde y el rojo: solo CHANGELOG/ci.yml). Fix:
  origen actual sin env + captura de la URL por `framenavigated` (sin carrera). El
  e2e-flows quedaba dependiente de producción (riesgo de flake aleatorio) — cerrado.
- **Verificación:** el CI del propio PR #21 corre los jobs nuevos (auto-validación);
  gitleaks probado además contra un secret sintético en una rama de prueba (y retirado) —
  evidencia en el seguimiento.

**Aceptación B4:** cada PR pasa secret scanning + OSV + SAST + npm audit; los workflows
declaran permisos mínimos; Dependabot abre su primer PR de rutina (o queda documentado con
el horario).

## B5 — DAST automatizado contra producción + pentest autorizado (ítem 9) · sin bump (verificación)

**Estado: COMPLETADO (PR #23, sin bump — solo suite de tests + docs).** Ejecución contra
producción (v4.22.2, 2026-12-02): **18/18 en verde** desde el sandbox del desarrollo
(BASE_URL=gestiondepalomares.cu; los 2 tests de navegador del smoke corren en CI, que
instala Chromium). Criterio del informe — "configuración equivalente a producción" —
cumplido al 100%: el barrido corrió contra producción real.

**Riesgo que cierra:** el informe exige pruebas dinámicas documentadas antes de declarar la
app apta; hoy la suite diaria cubre regresión no autenticada pero no un barrido DAST
estructurado.

- **Suite DAST** (`tests/e2e/dast.spec.ts`, proyecto `smoke` — corre junto al monitoreo
  diario y manual, no en cada PR para no competir con el deploy):
  - Rutas sensibles no expuestas: `/.env`, `/.git/config`, `/prisma/schema.prisma`,
    `/package.json`… → 404 sin contenido sensible.
  - `/api` raíz → 404 (ítem 5 verificado dinámicamente).
  - Matriz de métodos: `OPTIONS`/`TRACE`/`PUT`/`DELETE` sobre `/` y `/api/health` → sin
    comportamiento peligroso (TRACE no ecoe el cuerpo).
  - Cookies de sesión: si `POST /api/auth/…` setea cookie, los flags `HttpOnly`/`Secure`/
    `SameSite` presentes (regresión Fase 1).
  - Rate-limit: ráfaga acotada (p. ej. 6 POST a un endpoint sensible) → aparece 429/401
    sin degenerar el servicio (verificación dinámica de PG-14).
  - Headers de seguridad presentes en todas las rutas públicas (regresión Fase 1 + CSP
    enforce de ítem 1-2).
- **Ejecución contra producción** con resultados documentados (tabla de evidencias en el
  seguimiento) — equivalente a staging por ser el mismo build/config (el informe pide
  "configuración equivalente a producción").
- **Implementación (verificada 2026-12-02):** `tests/e2e/dast.spec.ts` (18 tests) en el
  proyecto `smoke` (testMatch ampliado `(smoke|dast)`): D1 rutas sensibles (10 rutas ×
  marcadores de contenido) · D2 /api raíz 404 · D3 matriz de métodos (TRACE sin eco con
  marcador único, OPTIONS/PUT/DELETE acotados, health vivo después) · D4 cookies (401 sin
  set-cookie + flags obligatorios si aparece) · D5 ráfaga de 6 POST (401/429, servicio
  vivo) · D6 headers+CSP+nonce en 5 rutas públicas. Pre-validación empírica con curl
  ANTES de escribir la spec (PUT / responde 200 con render benigno — documentado).
- **Paso manual del dueño:** `docs/fase4-pasos-manuales.md` — pentest autorizado con
  cuentas de prueba (qué contratar/ejecutar, alcance mínimo: auth/session/sync/qvapay,
  reglas de compromiso, cómo documentar los hallazgos y canalizarlos a la auditoría).

**Aceptación B5:** la suite DAST corre contra producción y queda en verde con evidencia
fechada; el checklist del pentest autorizado está entregado.

## B6 — Cierre de la fase (documentación) · sin versión

**Estado: COMPLETADO (2026-12-02).** `docs/SEGUIMIENTO-2026-12-02-FASE4-ENDURECIMIENTO.md`:
cadena B0→B5 (PRs, CI, deploys, evidencias), matriz de verificación real de los 9 criterios
de salida del informe §7, versionado de la fase (4.21.1→4.22.2), registro de las 7 incidencias
del camino y checklist de rotación de credenciales. §3 de fase4-pasos-manuales redactado.

- `docs/SEGUIMIENTO-<fecha>-FASE4-ENDURECIMIENTO.md`: cadena B0→B5 con PRs, CI, deploys y
  evidencias; matriz de verificación real; criterios de salida del informe §7 verificados.
- Estado COMPLETADO en este plan.
- **Rotación de credenciales (Vercel/GitHub/Neon)** — compromiso del dueño al cierre de las
  fases 3-4 (AGENTS.md §D9): checklist paso a paso en `docs/fase4-pasos-manuales.md`
  (qué rotar, dónde, en qué orden, y qué actualizar en los secretos de CI/Vercel). El
  secret "Protection Bypass" de Vercel YA fue revocado al inicio de la Fase 3.
- Recordatorio de la APK: los bloques web/server no disparan release de APK (la vigente
  sigue en 4.14.0); cuando el dueño quiera empaquetar: subir `VERSION` en el repo APK.

---

## Criterios de salida de la fase (verificación en B6)

| # | Criterio | Evidencia esperada |
|---|---|---|
| 1 | `dangerouslySetInnerHTML` eliminado con compuerta | grep 0 + test verde + intento de reintroduce → test rojo |
| 2 | Disclaimer veterinario por contrato + paso manual entregado | test de contrato + docs |
| 3 | Endpoint de salud documentado + `/api` raíz 404 | docs + test |
| 4 | Todos los caches en memoria con tope + TTL | tabla de inventario + test del tope |
| 5 | Ningún log con identificadores sensibles + compuerta CI | barrido documentado + verify-logs verde |
| 6 | Secret scanning + OSV + SAST + npm audit + permisos mínimos en CI | workflows + CI verde con los jobs nuevos |
| 7 | DAST ejecutado contra producción con resultados | suite + evidencia fechada |
| 8 | Pentest autorizado y revisión veterinaria formalizados como pasos manuales | checklists en docs |
| 9 | Rotación de credenciales entregada al dueño | checklist en pasos-manuales |

## Historial de la fase

- **B0 (2026-12-02):** plan + corrección previa de la autoría del commit de cierre de la
  Fase 3 (`1c99c2e` → `a79ee51`, deploy BLOCKED → READY).
- **B1 (2026-12-02):** `chart.tsx` eliminado (código muerto con el único
  `dangerouslySetInnerHTML`), compuerta `no-dangerous-html.test.ts` en la suite, decisión
  CSP style-src documentada en `csp.ts`. v4.21.1, PR #18, CI verde, deploy READY.
- **B2 (2026-12-02):** disclaimer veterinario por contrato (fuente única
  `medical-disclaimer.ts` + consumo en el formulario), endpoints operativos documentados
  en DEPLOY.md con `/api` raíz → 404 verificado en producción, compuerta
  `no-generic-api-endpoint.test.ts`, pasos manuales (revisión veterinaria) en
  `fase4-pasos-manuales.md`. v4.22.0, PR #19 (+fix del hallazgo Codex P2 sobre la
  afirmación de auth en DEPLOY.md: acotada con barrido real de las 90 rutas), CI verde,
  deploy READY (`dpl_2nuDJotAg77bHdQauqduSDKTHNpW`), smoke de producción en verde
  (versión 4.22.0, /api 404, health db up, disclaimer visible en el contrato).
- **B3 (2026-12-02):** tope duro `RATE_LIMIT_MAX_KEYS = 10.000` del `rateLimitMap`
  (purga de expiradas + expulsión de la más antigua; tests de expulsión y purga),
  barrido de 16 filtraciones de identificadores en logs (el plan documentaba 5; el análisis
  de interpolaciones `${...}` encontró las 11 restantes), compuerta `scripts/verify-logs.mjs`
  bloqueante en CI validada en ambos sentidos, inventario de los 5 caches con valores
  verificados. v4.22.1, PR #20.
- **B4 (2026-12-02):** pipeline de seguridad del CI. Creció de "sin bump" a **v4.22.2**:
  el CodeQL nuevo encontró 10 hallazgos reales (regex polinómica en /api/upload, 5 img src
  con datos de usuario, 2 logs de DOM en scripts, 2 en el harness qvapay-sim) — TODOS
  corregidos de verdad (función lineal + tests, allowlist de esquema safeImageSrc + tests,
  logging reducido, esquema http(s) del harness + exclusión documentada de ese único
  archivo). gitleaks: 9 falsos positivos sintéticos allowlistados por VALOR tras barrido
  local del historial (0 secrets reales); osv-scanner v2.7.1 con filtro P0-C2 (base: 19 dev
  + terser moderada, dentro de política); permisos mínimos en los 4 workflows;
  dependabot.yml (npm+actions, semanal). Validación en rama de prueba con secret sintético:
  tras el merge (se documenta en el seguimiento). PR #21.
- **B4-validación (2026-12-02):** rama de prueba `test/gitleaks-validacion-sintetico` con
  token ghp_ sintético de alta entropía → run 46943199843: **gitleaks FALLA** (regla
  github-pat detecta el archivo, leaks found: 1) mientras el resto de jobs queda verde —
  evidencia de que un secret real en un PR detiene el pipeline. PR #22 cerrado SIN merge y
  rama borrada. El plan §B4 pedía exactamente esta validación.
- **B5 (2026-12-02):** suite DAST `tests/e2e/dast.spec.ts` (18 tests, proyecto smoke) —
  D1 rutas sensibles · D2 /api 404 · D3 métodos sin eco · D4 cookies · D5 ráfaga · D6
  headers/CSP. **18/18 contra producción** desde el sandbox (pre-validadas con curl;
  hallazgo documentado: PUT / responde 200 con render benigno — sin riesgo). Checklist del
  pentest manual en fase4-pasos-manuales §2. Sin bump (solo tests + docs). PR #23.
- **B6 (2026-12-02):** cierre de la fase: SEGUIMIENTO-2026-12-02-FASE4-ENDURECIMIENTO.md
  (cadena B0→B5 con evidencias, matriz de los 9 criterios con verificación real, incidencias,
  rotación de credenciales) + §3 de fase4-pasos-manuales + estado COMPLETADA del plan. Sin
  bump (documentación).
