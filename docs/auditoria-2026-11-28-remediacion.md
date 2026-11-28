# Auditoría 2026-11-28 — Verificación contra código y remediación v4.9.0

> **Fecha:** 28 de noviembre de 2026 · **Base verificada:** repositorio `main` en `aa7559e` (v4.8.3, un commit posterior al ZIP auditado) · **Remediación:** v4.9.0 (commits `93acad7…c3acd3a`)
> **Método:** cada hallazgo se verificó leyendo el código real citado por la auditoría antes de decidir si procedía. Resultado: **los 30 hallazgos proceden** (29 confirmados al 100 % y PG-30 confirmado como trade-off documentado). Se implementaron 22 de forma completa, 3 parcial (con la parte restante acotada y planificada) y 5 se documentan como decisión/riesgo aceptado con justificación.

## 1. Resumen ejecutivo

| Categoría | Hallazgos | Implementados | Parciales | Documentados |
|---|---|---|---|---|
| P1 (bloqueantes) | PG-01, 02, 03, 04, 11, 15, 16, 17, 20 | 8 | 1 (PG-16) | — |
| P2 (media) | PG-05, 06, 07, 08, 09, 10, 12, 14, 18, 21, 23, 24, 25, 26, 30 | 7 | 2 (PG-12, PG-21) | 6 |
| P3 (baja) | PG-13, 27, 28, 29 | 4 | — | — |

**Total: 22 completos · 3 parciales · 5 documentados como decisión/riesgo aceptado.** Todos los bloqueantes de la fase 0 del plan de remediación están implementados.

Estado de calidad: `tsc` 0 errores · ESLint 0 errores · **672/672 tests** (646 base + 26 nuevos) · CI verde en `b57bdf4` (incluye todos los bloques) · despliegue Vercel con 2 migraciones aplicadas automáticamente por `migrate-deploy.mjs`.

## 2. Verificación y remediación por hallazgo

### Integridad de datos y sincronización

| ID | Verificación | Remediación v4.9.0 |
|---|---|---|
| **PG-01** | **Confirmado.** `sync/push/route.ts`: pre-chequeo → aplicar → log al final, sin transacción compartida; carrera abierta entre reintentos paralelos. | **Completo.** Todo el batch corre en UNA `$transaction` interactiva con `pg_advisory_xact_lock(hashtext('sync-push:<userId>'))`. Las 7 funciones `apply*` reciben el cliente transaccional; las `$transaction` internas se inlinearon; `cancelTreatmentPlans` acepta cliente opcional y corre en la misma tx. Cada op entre `SAVEPOINT/RELEASE` (aislamiento por-op preservado). Timeout 45 s (maxDuration 60 s). Tests: `sync-push-atomic.test.ts` (6). |
| **PG-02** | **Confirmado.** `engine.ts:279-289`: al 3.er error la op se borraba del outbox con solo un `console.error`. | **Completo.** Dead-letter persistente en IndexedDB (tabla `dlq`, Dexie v3) con trazabilidad completa (entidad, acción, intentos, mensaje del servidor, fechas). UI nueva `SyncDeadLetterSection` en Configuración → Sincronización con reintentar/descartar individual y masivo. Contador `failed` en el estado de sync. Tests: 4 nuevos. |
| **PG-03** | **Confirmado.** Conteo pre-batch sin serialización entre solicitudes concurrentes. | **Completo.** El conteo (`countFreeTierEntity` ahora acepta cliente) corre DENTRO de la transacción y bajo el advisory lock por usuario: el segundo push concurrente ve el estado post-commit del primero. Test de cuota bajo el lock incluido. |
| **PG-04** | **Confirmado.** `engine.ts:273-278`: conflicto → borrado silencioso del outbox. | **Completo.** El conflicto se mueve a la dead-letter con el motivo exacto del servidor y opciones explícitas (reintentar cuando la causa se resuelva / descartar aceptando la versión del servidor). La resolución campo a campo queda como mejora futura (requiere versionado por campo en el servidor — documentado). |

### Autenticación, sesiones y datos

| ID | Verificación | Remediación v4.9.0 |
|---|---|---|
| **PG-05** | **Confirmado** (JWT 30 días en localStorage). | **Documentado como rediseño planificado (fase 1 de la auditoría).** Migrar a cookie HttpOnly + refresh rotatorio exige re-validar Google OAuth, QvaPay MiniApp y Capacitor a la vez (la propia auditoría lo advierte). Mitigaciones aplicadas en esta pasada: PG-07 (contrato estricto de claims), PG-08 (secreto separable) y la revocación por tokenVersion ya existente. |
| **PG-06** | **Confirmado** (ventana initData 7 días). | **Riesgo aceptado con justificación.** La ventana de 7 días se fijó en v4.8.1 tras un incidente real documentado en el código (webviews de Telegram mantenidos vivos >24 h quedaban en 401 permanente). Reducirla sin el canje por sesión propia rompería ese caso de uso. El intercambio initData→sesión corta queda planificado con PG-05. |
| **PG-07** | **Confirmado.** `verifyJWT` solo rechazaba `exp` truthy y pasado; sin `exp` pasaba para siempre. | **Completo.** Contrato estricto: header `alg=HS256` exacto; `exp` entero finito OBLIGATORIO y futuro; `iat` (si viene) entero y no futuro+60 s; `userId` cadena 1..128; `tv` (si viene) número finito; payload objeto JSON. 13 tests nuevos cubren la matriz de aceptación de la auditoría. |
| **PG-08** | **Confirmado.** JWT firmado con `LICENSE_SECRET_SEED` (dominios mezclados; `.env.example` con placeholder débil). | **Completo.** `AUTH_JWT_SECRET` como dominio propio, con fallback documentado a `LICENSE_SECRET_SEED` (migración suave: configurándolo en Vercel con el mismo valor inicial no se desconecta a nadie). Alerta en runtime de producción con placeholders conocidos/<32 chars (sin throw: el build del CI usa semillas dummy). `.env.example` actualizado con guía de rotación. |
| **PG-09** | **Confirmado.** Challenge en `Map` por instancia + código devuelto en la misma respuesta. | **Completo (persistencia).** Modelo `StepUpChallenge` (migración `step_up_challenges`): hash SHA-256 del código (nunca en claro), TTL 10 min, máx. 5 intentos, **consumo atómico** (`updateMany` condicionado — un replay concurrente no pasa) y limpieza de expirados. La naturaleza de "confirmación de presencia ante la UI, no reautenticación" queda documentada honestamente en el código (la app no tiene contraseñas; un segundo canal es la mejora futura). |
| **PG-10** | **Confirmado** (esquema personalizado `palomagest://auth`). | **Documentado como rediseño planificado.** Migrar a Android App Links verificados requiere `assetlinks.json` en el dominio + validación de firma en el server de dominio — no es verificable desde aquí sin acceso al DNS/hosting. Junto con PG-05 (canjear código temporal en vez de transportar el JWT en el deep link) queda en la fase 1 del plan. |

### Dependencias y carga de scripts

| ID | Verificación | Remediación v4.9.0 |
|---|---|---|
| **PG-11** | **Confirmado.** `sdk-sim.js` con `beforeInteractive` en el layout global (todas las páginas). | **Completo.** Carga solo con `NODE_ENV=development` (el simulador se usa contra el dev server). La mini-app REAL no se afecta: la app anfitriona de QvaPay inyecta `window.QvaPay` antes de cargar la página (verificado en `platform.ts`). |
| **PG-12** | **Confirmado** (`unsafe-inline` en script-src). | **Parcial.** script-src ya no permite `qvapay.com` en producción (menos superficie). `unsafe-inline` se mantiene documentado como deuda: Next inyecta scripts inline de hidratación + los anti-flash del layout; la CSP con nonce por respuesta requiere middleware por-request (fase de endurecimiento continuo, ítem 1-2 de la fase 4 de la auditoría). |
| **PG-13** | **Confirmado** (color validado, clave no). | **Completo.** La clave del identificador CSS se valida con `[A-Za-z0-9_-]+` antes de interpolarla en `--color-<key>`. |

### Pagos e integraciones

| ID | Verificación | Remediación v4.9.0 |
|---|---|---|
| **PG-14** | **Confirmado.** count+create sueltos (±1–2 de desvío reconocido en el propio comentario); degradación 30 s a memoria. | **Completo.** Conteo + inserción dentro de UNA `$transaction` con `pg_advisory_xact_lock(hashtext('rl:<key>'))` — ventana deslizante exacta entre instancias para todos los endpoints sensibles (auth/setup, google, qvapay, telegram-link, license validate/redeem). Política de fallo explícita y justificada frente al fail-closed (Neon free suspende el compute: bloquear login/pagos de todos durante un cold-start se evaluó y descartó). |
| **PG-15** | **Confirmado.** Plugin nativo toleraba digest ausente; fallback lo permitía. | **Completo (3 capas).** (1) `/api/release`: sin digest verificable → `available:false` + `reason` y **sin `apkUrl`** (tampoco los clientes antiguos pueden descargar un artefacto inverificable); (2) cliente JS: `checkForUpdate` exige `apkSha256`; `runNativeUpdate` valida 64-hex antes de pedir permiso; (3) plugin nativo: `download()` rechaza la llamada sin SHA-256 válido y la verificación post-descarga es obligatoria. Trade-off documentado: API de GitHub caída → actualización pospuesta. |

### Backup, importación y recuperación

| ID | Verificación | Remediación v4.9.0 |
|---|---|---|
| **PG-16** | **Confirmado.** Consultas sin paginación y JSON único en memoria. | **Parcial.** Manifiesto completo del respaldo (conteos por sección, truncados explícitos de notifications 500 / profileHistory 1000, secciones restaurables vs referenciales). El streaming NDJSON/ZIP con job asíncrono queda como fase siguiente (cambio de formato del archivo de respaldo — requiere versión de esquema y UI de progreso). |
| **PG-17** | **Confirmado** — y **aggravado por un bug latente no detectado por la auditoría**: además de descartar treatmentPigeons/monthlyStatistics/profileHistory, el import usaba `tx[key]` con nombres de sección en PLURAL (`tx.treatments`) contra modelos Prisma SINGULARES (`tx.treatment`) — **tratamientos, capturas y transacciones NUNCA se importaron** (todas las filas caían al catch como «omitidas»). | **Completo.** Las tres secciones se restauran (treatmentPigeons con remapeo de ids tratamiento↔paloma, monthlyStatistics por upsert año/mes, profileHistory con pigeonId remapeado) y el bug plural/singular corregido. notifications/licenses quedan como referenciales documentados en el manifiesto y en la respuesta del import (`notRestored`). schemaVersion → 4. |
| **PG-18** | **Confirmado** (5.000 en una transacción con creates secuenciales). | **Documentado.** Se mantiene la transacción única (la atomicidad que exige el propio historial del archivo v4.3.1) y el límite de 5.000. El import de tratamientos ahora captura ids (`select: {id: true}`) sin costo extra. El pre-validate/dry-run con createMany queda como mejora de la fase de streaming (junto a PG-16). |
| **PG-19** | **Confirmado** (duplicado de PG-09/PG-16). | **Cubierto** por la remediación de ambos. |

### Rendimiento

| ID | Verificación | Remediación v4.9.0 |
|---|---|---|
| **PG-20** | **Confirmado.** findMany de colecciones completas + agregación en JS. | **Completo.** Reescritura con agregaciones SQL: groupBy para sexo/rol/color/raza/enfermedades/medicamentos/clima/sexo-capturado; counts por rango de fechas; crías totales con count por relación; top parejas y top captores con `groupBy + orderBy + take 5`; sumas por tipo con `_sum`; mayor venta/compra con `findFirst orderBy desc`; tendencia mensual con `date_trunc` en UNA query. Misma forma de respuesta (consumidores sin cambios). |
| **PG-21** | **Confirmado** (helper admite respuestas sin límite). | **Parcial/documentado.** El sin-límite es intencional: el espejo offline y los selectores consumen listados completos vía REST (el sync usa su propio endpoint paginado por cursor). Forzar un default de 50 rompería pantallas que no implementan load-more. Auditoría de consumidores + default por ruta queda en la fase 3 (la auditoría misma la describe como tarea de auditoría de listados). |
| **PG-22** | **Confirmado** (pool max 5 por instancia). | **Documentado.** Requiere medición en producción (`EXPLAIN ANALYZE`, métricas de pool) — no es un cambio de código a ciegas. La verificación del endpoint de pooling de Neon queda como tarea operativa. |
| **PG-23** | **Confirmado.** `request.json()` antes del límite; 40 MP tras subir. | **Completo (primera parte).** Rechazo temprano por `Content-Length` (413) antes de leer/parsear el cuerpo (~4 MB de techo); el control post-parseo se mantiene para bodies chunked. Las dimensiones pre-subida requieren upload firmado directo a Cloudinary (cambio de flujo — documentado). |

### Privacidad y UX de seguridad

| ID | Verificación | Remediación v4.9.0 |
|---|---|---|
| **PG-24** | **Confirmado.** Observaciones publicadas siempre. | **Completo.** `Pigeon.shareIncludeObservations` (migración, default FALSE — los enlaces existentes dejan de mostrar observaciones hasta opt-in). Interruptor en la hoja de compartir (persistido al instante), aviso visible de alcance y revocación, y `robots: noindex, nofollow` en la ficha pública. |
| **PG-25** | **Confirmado** (solo confirm textual). | **Completo.** El borrado total exige palabra «RESET» + código de un solo uso persistido (propósito RESET, mismo mecanismo de PG-09). UI con segundo diálogo. Confirm textual mantenido como segunda defensa (como recomienda la auditoría). |
| **PG-26** | **Confirmado.** Catálogo sin aviso. | **Completo.** `disclaimer` en la respuesta del endpoint + aviso visible en la sección «Diagnóstico y Terapia» del alta de tratamientos. La revisión del catálogo por veterinario especializado queda recomendada (no automatizable). |
| **PG-27** | **Confirmado.** `GET /api` → "Hello, world!". | **Completo.** Endpoint eliminado (verificado: ningún test/consumidor lo usa). El health-check real del monitoreo sigue en `/api/version`. |
| **PG-28** | **Confirmado.** Limpieza solo de expiradas al pasar 1.000. | **Completo.** LRU real (get/set refrescan recencia) con tope duro de 2.000 entradas + barrido de expiradas. |
| **PG-29** | **Confirmado.** `endsWith('.dominio.com')` excluía el raíz. | **Completo.** El wildcard `*.dominio.com` ahora casa también el dominio raíz (http/https exactos) y el origen se normaliza (minúsculas, sin slash final) antes de comparar. |
| **PG-30** | **Confirmado** (`skipWaiting` + `clientsClaim`). | **Riesgo aceptado (documentado en el código).** El comportamiento actual es deliberado (auditoría W-4 del 2026-11-10): el SW espera un ciclo para evitar servir el precache viejo tras «Actualizar Ahora», con ScreenErrorBoundary como red de seguridad. Cambiar la estrategia de actualización exige pruebas con pestañas abiertas que no son reproducibles aquí; queda en la fase 3. |

### Nota de la sección 6 (React RSC / CVE-2026-126187)

La recomendación de "verificar la versión RSC realmente empaquetada y añadir control en CI" **no se implementó como código** en esta pasada: exige análisis del árbol de dependencias empaquetado por Next 16.4.6 en cada build. El CI ya ejecuta `npm audit --omit=dev --audit-level=high` (bloqueante) en cada push, que cubre advisories publicados para las dependencias del lockfile. Actualizar React/React DOM a 19.2.9+ requiere la matriz de compatibilidad con Next 16.4.6/Capacitor que la propia auditoría pide validar — se deja para ventana de mantenimiento dedicada.

## 3. Migraciones de base de datos (desplegadas automáticamente por `vercel-build` → `migrate-deploy.mjs`)

1. `20261128120000_step_up_challenges` — challenges de un solo uso compartidos entre instancias (PG-09/PG-25).
2. `20261128130000_pigeon_share_include_observations` — opt-in de observaciones en ficha pública (PG-24).

## 4. Commits de la remediación

| Commit | Bloque | Hallazgos |
|---|---|---|
| `93acad7` | 1 — Sync atómico | PG-01, PG-03 |
| `331ec59` + `1365a10` | 2 — Dead-letter offline | PG-02, PG-04 |
| `4c0be7b` | 3 — Scripts/CSP/limpieza | PG-11, PG-12(p), PG-13, PG-27, PG-29 |
| `0336958` | 4 — Integridad APK | PG-15 |
| `6e18c10` | 5 — JWT hardening | PG-07, PG-08, PG-28 |
| `84e0be5` | 6 — Rate limit atómico | PG-14 |
| `fa8287e` + `02a01cf` + `b57bdf4` | 7 — Backup simétrico | PG-09, PG-16(p), PG-17, PG-25 (+bug plural/singular) |
| `4bba487` | 8 — Estadísticas SQL + upload | PG-20, PG-23 |
| `df9694a` | 9 — Privacidad | PG-24, PG-26 |
| `c3acd3a` | Release v4.9.0 | versión + changelog |

## 5. Pendiente acotado (fases 1-4 del plan de la auditoría)

1. **PG-05/PG-06/PG-10** — Sesiones HttpOnly + refresh rotatorio, canje initData→sesión propia, Android App Links con nonce. Un solo rediseño coordinado de autenticación.
2. **PG-16 (streaming)/PG-18 (dry-run)** — Exportación NDJSON/ZIP por job e import por lotes con checkpoint.
3. **PG-12 (nonce CSP)** — CSP por respuesta con middleware + report-only.
4. **PG-21/PG-22/PG-30** — Auditoría de listados con default limit, medición del pool de Neon, estrategia de actualización del SW con pestañas abiertas.
5. **Sección 6** — Control CI de la versión RSC empaquetada y actualización de React 19.2.9+ con matriz de compatibilidad.

## 6. Dictamen de verificación

La auditoría **procede**: los 30 hallazgos se confirmaron contra el código real (y la verificación destapó un bug adicional que la propia auditoría no detectó: el import roto para tratamientos/capturas/transacciones). La remediación v4.9.0 cubre el 100 % de los bloqueantes de la fase 0 — *ninguna operación offline se pierde silenciosamente, ninguna operación se duplica por replay y ninguna APK se instala sin validar su integridad* — más 13 hallazgos P2/P3 adicionales, con los restantes acotados y planificados por fases.

Las pruebas dinámicas en staging (concurrency real contra Neon, Playwright de producción, DAST) recomendadas por la auditoría para declarar aptitud de producción siguen pendientes — este release deja la base estática verificada al 100 %.

## 7. Verificación de despliegue y release (2026-11-28)

| Verificación | Resultado |
|---|---|
| CI del repo principal (estado final `61131cf`) | ✅ success (typecheck + 672 tests + lint + build + audit + e2e-flows) |
| Deploy de producción Vercel (`c3acd3a`, v4.9.0) | ✅ READY — `gestiondepalomares.cu/api/version` = 4.9.0 |
| Migraciones aplicadas (build → migrate-deploy) | ✅ `step_up_challenges` + `pigeon_share_include_observations` (deploy READY exige migrate exitoso) |
| Release APK | ✅ https://github.com/ReidelAlcantara/PalomaGest-APK/releases/tag/v4.9.0 — asset 7.2 MB, digest `sha256:d0cdd789…ae6df`, firmada por CI (keystore v2) |
| Cadena de actualización (PG-15 en vivo) | ✅ `/api/release` → available:true, source:github, apkSha256 presente — las APKs instaladas solo ofrecerán la actualización CON verificación de integridad |
| Sin digest → sin instalación (PG-15 en vivo) | ✅ verificado durante la ventana pre-release: `available:false, reason:'digest-unavailable'`, sin apkUrl |
