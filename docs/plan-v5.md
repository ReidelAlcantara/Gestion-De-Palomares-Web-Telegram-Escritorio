# PLAN MAESTRO V5 — PalomaGest «Transformación radical» (documento vigente)

> **Estado: VIGENTE.** Adaptación operativa del Plan Maestro V5.0 (PDF entregado al dueño,
> 7-dic-2026, elaborado por GLM 5.3/Z.ai para Reidel Alcantara Castellano). Este documento
> es la referencia de trabajo en el repo; el PDF original queda como fuente completa de
> contexto (investigación de nicho, matriz de competencia, anexos de fuentes).

**Producto:** PalomaGest — Gestión Integral de Palomares · Web/PWA · APK Android · QvaPay · Telegram/Bot
**Base de partida:** v4.26.0 (2026-12-06) · **Sello final previsto:** 5.0.0
**Duración estimada:** 14-16 semanas en bloques por sesión (misma cadencia de F0-F9)

---

## 1. Tesis estratégica

PalomaGest no reescribe lo que funciona: **evolución de la base, revolución de las
funciones**. Ningún competidor hispano combina hoy español nativo + offline real + pagos
locales (qUSD/estrellas/CUP) + cuatro canales. La V5 salta de «gestor de registros» a
«plataforma del deporte»: genética cuantificada, copiloto IA en español, clubes y torneos
digitales, mercado con reputación y subastas.

## 2. Principios rectores (innegociables)

1. **Compatibilidad primero**: esquema y API evolutivos; migraciones reversibles; ninguna
   función V5 rompe datos v4.
2. **Reglas absolutas intactas**: tiempos de pichones, bajas, anti-duplicados — cada fase
   AGREGA pruebas de contrato, no las relaja.
3. **Offline como requisito**: toda función de registro nueva pasa por Dexie/outbox o
   declara explícitamente su necesidad de conexión.
4. **Privacidad por defecto**: perfiles/rivalidades/clubes opt-in; el punto de captura jamás
   sale de la cuenta del usuario.
5. **Monetización honesta**: Free generoso; Pro 1 USD/año (1 qUSD · 50 ⭐ · 500 CUP); plan
   Club (referencia ~20 USD/año por club, a validar por el dueño).
6. **Directrices del repositorio (D1-D9)**: español, versionado de 5 puntos, flujo
   git/CI/Vercel/APK completo, documentación por fase.

## 3. Los ocho pilares

| Pilar | Concepto | Módulos | Fase | Prioridad |
|---|---|---|---|---|
| **P1 Genética y pedigrí avanzado** | Del árbol al COI cuantificado y planificador de cruces | Mi Palomar, Reproducción | B | Alta |
| **P2 Salud 2.0** | Calendario preventivo, stock y **período de retirada** | Tratamientos | C | Alta |
| **P3 Capturas y entrenamiento pro** | Temporadas, jornadas, rivalidades, clima | Capturas, Estadísticas | D | Alta |
| **P4 Liga digital y clubes** | Clubes de usuario, torneos, tabla en vivo | Competiciones | E | Alta |
| **P5 Copiloto IA** | Asistente en español sobre los datos del propio palomar | Todos + bot | G | Diferenciadora |
| **P6 Comunidad y mercado 2.0** | Subastas, reputación, perfiles, se busca, insignias | Compra-Venta | F | Media-alta |
| **P7 Telemetría e integraciones** | Chip/RFID, GPX/KML, export CSV, API v1 | Capturas, Export | H | Media |
| **P8 Equipo y plataforma** | Roles del palomar, i18n ES/EN, refresco visual | Configuración | **A** | Base |

## 4. Hoja de ruta (fases → versiones menores)

| Fase | Alcance | Criterios de salida | Versión | Estado |
|---|---|---|---|---|
| **A. Cimientos** | Esquema base entidades V5, i18n ES/EN (P8-2), roles del palomar (P8-1), verificación sandbox QvaPay (P8-3) | Interfaz bilingüe conmutable; cuidador registra y el dueño ve; sandbox semanal en verde | **4.27.0** | ✅ **COMPLETADA (2026-12-07)** |
| B. Genética | P1 completo: COI, COI pareja, planificador, matriz, pedigrí 5 gen., fenotipo, camadas, linajes | Casos de prueba genética verdes; PDF 5 gen.; planificador recomienda con explicación | 4.28.0 | ✅ **COMPLETADA (2026-12-08)** |
| C. Salud 2.0 | P2: calendario sanitario, retirada, stock, biblioteca ampliada, historia clínica | Retirada bloquea inscripción (pruebas); recordatorios por bot | 4.29.0 | ✅ **COMPLETADA (2026-12-09)** |
| D. Capturas pro | P3: temporadas, jornadas, rivalidades, clima, entrenamientos | Ciclo offline de jornada; ranking velocidad; correlación clima | 4.30.0 | ✅ **COMPLETADA (2026-12-10)** |
| E. Liga y clubes | P4: clubes, torneos, resultados, tabla en vivo, ranking federado, cobros, certificados | Torneo de 2 jornadas con 2 miembros end-to-end en staging y producción | 4.31.0 | ✅ **COMPLETADA (2026-12-12)** — núcleo P4 (clubes+torneos+tabla); ranking federado/cobros/certificados programados para iteración de seguimiento (Fase H/contorno del plan) |
| F. Comunidad | P6: subastas, reputación, destacados, se busca, perfiles, tarjetas, insignias | Subasta completa con 2 usuarios; insignias por hitos; perfil público | 4.32.0 | ✅ **COMPLETADA (2026-12-12)** — núcleo P6 (subastas+anti-snipe+reputación+perfil público+insignias+se busca+destacados+tarjetas); difusión por bot del «se busca» a la comunidad cercana programada para iteración de seguimiento (requiere suscripción por zona — infraestructura de privacidad a diseñar, mismo contorno que el ranking federado de la Fase E) |
| G. Copiloto IA | P5: asistente, hallazgos semanales, análisis foto, cruce explicado, pronóstico | Respuestas <4 s con datos reales; informe semanal; límites y auditoría | 4.33.0 | ✅ **COMPLETADA (2026-12-14)** — P5 completo (asistente determinista ES + hallazgos semanales por bot + análisis de foto educativo + cruce explicado + pronóstico con intervalos); privacidad §7.4 documentada en docs/COPILOTO-PRIVACIDAD.md; modelo de lenguaje externo NO requerido para el hito (motor determinista sobre agregaciones reales — una superficie LLM puede sumarse en Fase H como mejora opcional) |
| H. Telemetría y cierre | P7 + refresco visual V5, tour V5, landing, estabilización | API v1 documentada; GPX verificado; suite completa verde; lanzamiento | **5.0.0** | ✅ **COMPLETADA (2026-12-20)** — P7 completo: telemetría GPS (GPX/KML comprimidos con re-export byte a byte — roundtrip probado en CI), API v1 de solo lectura con tokens personales (docs/API-V1.md, Pro, revocación fail-closed, cuota por token), exportación CSV para Excel y chip/RFID offline-first; tour V5 con lámina del copiloto, landing del lanzamiento y suite 1.477 verde — **sello 5.0.0: las ocho fases (A→H) cerradas** |

### Orden y dependencias
A crea el terreno (esquema, idiomas, roles — y el cierre del pendiente de sandbox).
Genética (B) va antes que el copiloto (G) porque la IA consume el COI. Capturas pro (D)
antes que la liga (E) porque los torneos puntúan sobre jornadas. Comunidad (F) después de
la liga para que el perfil tenga temporada y medallero que presumir. Telemetría (H) cierra
(menor dependencia interna).

## 5. Entidades nuevas por pilar (resumen del plan §7.1)

| Pilar | Entidades Prisma | Notas |
|---|---|---|
| **P8 (Fase A)** | `User.locale`, `LoftMember`, `LoftInviteCode` | ✅ migración `20261207120000_v5_fase_a_cimientos` |
| P1 Genética | `Lineage`, cache de relaciones/COI, campos fenotipo y linaje en `Pigeon` | COI recalculado por trabajo programado |
| P2 Salud | `HealthProtocol`, `MedicationStock`, días de retirada en catálogo | Vademécum ampliado por semilla versionada |
| P3 Capturas | `Season`, `SeasonEnrollment`, `Round`, `Training`, campos rival/clima en `Capture` | Capturas existentes → temporada por omisión | ✅ migración `20261210120000_v5_fase_d_capturas` |
| P4 Liga | `Club`, `ClubMembership`, `Tournament`, `TournamentRound`, `TournamentResult`, `ClubEnrollment` | Reutiliza motor de pagos y Licencia |
| P5 Copiloto | Registro de consultas + caché de hallazgos | Sin PII; retención corta |
| P6 Comunidad | `Auction`, `Bid`, `Rating`, `PublicLoftProfile`, `Badge`, `UserBadge`, `LostAlert` | Mercado migra por adición de estado |
| P7 Telemetría | `GpsTrack`, `ApiToken` | GPX comprimidos fuera de la BD relacional |

Cada fase agrega sus entidades con su migración, validada primero en rama efímera de Neon
(técnica F0-F9) y aplicada en el build de Vercel.

## 6. Métricas de éxito (objetivos de gestión, línea base con métricas F9)

| Métrica | 90 días desde 5.0.0 | 180 días |
|---|---|---|
| Cuentas registradas | +50 % | cierre x3-x5 de la base |
| WAU | +30 % | +100 % |
| Conversión Free→Pro | mantener o superar base | tendencia al alza |
| Clubes activos | 10 | 25 |
| Ejemplares con COI | mayoría de palomares Pro | cobertura estándar |
| Subastas completadas | primeras 50 | flujo mensual estable |
| CI/suite | ampliada por fase, siempre verde | idem + presupuesto rendimiento |

## 7. Registro de ejecución del plan

| Fecha | Bloque | Resultado |
|---|---|---|
| 2026-12-20 | **Fase H (v5.0.0) — LANZAMIENTO** | ✅ Telemetría e integraciones + cierre (P7 según el plan §5): pistas GPS (P7-2: pestaña Telemetría de Capturas — importación GPX 1.1/KML con resumen deportivo por el MOTOR PURO compartido cliente-servidor `gpx-core.ts` (distancia haversine/duración/desnivel, cero deriva); el ORIGINAL comprimido (gzip+base64) en una sola columna de bytes con límite 1,5 MB/20k puntos — adaptación documentada del «fuera de la BD relacional» para el Hobby actual; re-export BYTE A BYTE por `/api/tracks/[id]/gpx` con roundtrip parse→serialize probado — «GPX verificado»; función online declarada, Free 2/Pro ilimitado); API v1 (P7-1: tokens personales Pro — el valor viaja UNA vez, la BD guarda SHA-256 con lookup único, prefijo visible, revocación fail-closed por fila, tope 5 activos; GET /api/v1/{pigeons,pigeons/[id],captures} con Bearer, 401/402/429 explícitos y cuota 120/10 min por token persistida; uso medido sin PII — política del copiloto; docs/API-V1.md); exportación CSV (P7-3: `/api/export/csv?type=pigeons|captures` con BOM UTF-8, «;» y coma decimal, velocidad m/min del mismo motor del ranking — Pro 'export'); chip/RFID (P7-4: `Pigeon.chipCode` opcional sin unicidad forzada + índice (userId, chipCode), en alta/perfil/búsqueda/API/CSV, offline-first por whitelist del sync con validación ≤64 del REST); cierre V5: tour con lámina del copiloto + descripciones V5, landing del lanzamiento con cifras reales (155 endpoints, 62 modelos); migración aditiva `20261220120000_v5_fase_h_telemetria` generada con prisma migrate diff del esquema 4.33 exacto al 5.0 (deriva CERO por construcción, reversible con DROP); +65 pruebas → suite 1.477 verde; i18n ES/EN 41 claves paridad · **LICENCIA + APERTURA**: decisión del dueño — repo abierto al público con licencia restrictiva PolyForm Noncommercial 1.0.0 (`Required Notice` del autor en `LICENSE`) para desbloquear la facturación de Actions (runners estándar gratis en públicos) y completar el lanzamiento; escaneo de secretos del historial completo de todas las ramas antes de abrir: limpio |
| 2026-12-14 | **Fase G (v4.33.0)** | ✅ Copiloto IA (P5 completo según el plan §6.5): asistente conversacional (P5-1: motor determinista ES con detección de intención por vocabulario del nicho — PALOMAR_SUMMARY/BREEDING_STATUS/HEALTH_STATUS/CAPTURE_PERFORMANCE/FINANCES — sobre agregaciones reales en PostgreSQL; respuestas SIEMPRE trazables a datos de la cuenta, nunca inventadas; <4 s por construcción: sin llamadas externas; disponible en la app (pantalla Copiloto con chat) y en el BOT (texto libre no-comando → handleCopilotInBot); plan Pro con límite diario 30 consultas compartido APP+BOT, ventana de calendario UTC; auditoría copilot_queries SIN PII — intención/canal/recordsUsed/latencyMs, la pregunta JAMÁS se persiste, purga física a 90 días); hallazgos semanales (P5-2: las TRES señales del plan — tendencia de capturas semana vs anterior, alerta de consanguinidad con COI real de las parejas activas (umbral «línea» 6,25 % del motor de la Fase B), retiradas próximas + lotes de botiquín por vencer; cache copilot_insights UNA fila por usuario por semana ISO «una vez por palomar, no por usuario conectado»; Notification COPILOT_INSIGHTS idempotente `copilot-insights:{user}:{isoWeek}` entregada lunes 09:00 UTC por el MISMO pipeline del bot — tick de 15 min en notifications-cron.yml); análisis de foto (P5-3: valoración EDUCATIVA con sharp local — nitidez por varianza del Laplaciano, exposición, encuadre del sujeto, resolución + observación fenotípica de la paleta etiquetada como observación nunca diagnóstico; ni la imagen ni sus métricas se persisten); cruce explicado (P5-4: top-3 de parejas elegibles con el motor planCrossings de la Fase B — COI, nivel de riesgo y explicación legible por pareja, sinopsis en lenguaje natural; la elección sigue siendo del criador); pronóstico de temporada (P5-5: proyección de Poisson del ritmo diario OBSERVADO con intervalos 68 %/95 % y etiquetado explícito de ESTIMACIÓN — nunca promesa de resultados); rutas /api/copilot/{chat,photo,crossing,forecast,insights} + /api/copilot/insights/materialize (CRON_SECRET o admin, fail-closed) con 401/402/429 explícitos; migración aditiva de 2 tablas + 1 valor de enum validada con la cadena completa de 29 migraciones sobre PostgreSQL real (deriva CERO, smoke funcional, reversibilidad); privacidad §7.4 documentada en docs/COPILOTO-PRIVACIDAD.md (qué sale y qué no); i18n ES/EN 48 claves paridad; suite ampliada (+30 pruebas) |
| 2026-12-12 | **Fase F (v4.32.0)** | ✅ Comunidad y mercado 2.0 (P6 completo según el plan §6.6): subastas temporales (P6-2: cierre 1 h–30 días, incremento mínimo 5% del inicial con piso 1, ANTI-SNIPING de 2 min que solo EXTIENDE el cierre — contado y visible; candado advisory por subasta en la transacción de puja; publicar Pro / pujar de todos); ganador notificado por BOT (tick de 15 min del workflow: updateMany con candado OPEN, puja ganadora determinista mayor-monto→más-antigua, Notification AUCTION_WON idempotente por `auction:{id}:won` — mismo pipeline del calendario sanitario); reputación (P6-3: valoración cruzada SOLO tras SETTLED — pago confirmado, papel DERIVADO del participante jamás del input, unique (subasta, calificador), resumen en LOTE visible en el anuncio del mercado y la subasta; subasta ganada sin pagar deja CONSTANCIA append-pura y afecta reputación — regla del plan §6.6); perfil público del palomar (P6-1 Pro: página opt-in /loft/[slug] con portada, destacados máx 6 PROPIOS, temporada con el MISMO motor de velocidad de la Fase D e insignias; og:image para WhatsApp/Telegram; no-index; editar/retirar siempre del dueño); insignias por hitos reales (P6-7: catálogo versionado 5 categorías × bronce-diamante con umbrales sobre la cuota Free, siembra upsert idempotente, evaluación idempotente con Notification BADGE_EARNED, vitrina con progreso al próximo hito); «se busca» (P6-5: zona como TEXTO — el punto de captura jamás se publica; anillo o color identificable; tira comunitaria; ciclo FOUND/CANCELLED append; cuota Free 2 activas); destacados del mercado (P6-4 Pro: «el mercado migra por adición de estado» — featuredAt/featuredUntil, tira «Destacados» máx 6, 7 días, máx 2 vigentes por usuario, caduca solo); tarjetas para presumir (P6-6: enlace del perfil a WhatsApp/Telegram con la marca V5 — completa el trio con /p/[token] existente); migración aditiva de 7 tablas + 2 columnas + 2 valores de enum generada con prisma migrate diff (deriva CERO por construcción) y validada con la cadena completa de 28 migraciones sobre PostgreSQL real (smoke funcional de cascadas/uniques y reversibilidad); i18n ES/EN 140 claves paridad; +66 pruebas → suite 1.383 verde |
| 2026-12-12 | **Fase E (v4.31.0)** | ✅ Clubes digitales (P4-1: fundar con slug público + membresía ORGANIZER en la misma transacción; códigos de invitación de 8 caracteres con hash SHA-256 persistido, un solo uso, 7 días, tope 10 activos — diseño anti-replay del Equipo del Palomar; cuota Free 1 club); torneos de temporada (P4-2: puntuación configurable por posición hasta 10 categorías 1-999 pts saneada por el motor, default 1º=10/2º=6/3º=4; jornadas con punto de suelta SOLO nombre); tabla de posiciones en vivo (P4-4: motor puro buildStandings con desempates puntos→victorias→mejor posición→alfabético, medallero, detalle por jornada; MISMA tabla en la página pública /api/clubs/[slug]/public); carga de resultados SOLO organizador (P4-3: recarga total con tumba, puntos calculados del scoring jamás del input, auditoría append-pura TournamentResultAudit); inscripción con COMPUERTA DE RETIRADA (P4-6←P2-2, regla nueva absoluta: assertNoWithdrawal bloquea con aviso de medicamento/enfermedad/fecha exacta, liberación al vencer — probada con 6 casos); migración aditiva de 7 tablas + 4 enums validada con la cadena completa de 27 migraciones sobre PostgreSQL real (deriva CERO, smoke funcional con cascadas/uniques, reversibilidad); i18n ES/EN 59 claves paridad; +18 pruebas → suite 1.317 verde |
| 2026-12-11 | **Parche (v4.30.1)** | 🐛 Fix del reporte del dueño: pestañas Prevención/Stock del módulo Tratamientos quedaban cargando indefinidamente y el botón «Nuevo» nunca se habilitaba — causa raíz en useI18n() (la función t se recreaba por render → bucle infinito de fetch en los loaders con deps [t]); t pasa a ser función module-level de identidad constante leyendo el locale del store en cada invocación; regresión de 4 casos verificada contra el código del bug; suite 1.303 verde |
| 2026-12-10 | **Fase D (v4.30.0)** | ✅ Temporadas y jornadas (P3-1/P3-2: entidades sincronizadas offline-first — el ciclo completo temporada → jornada → captura → cierre corre SIN red por whitelists/validaciones del push; pestaña «Temporadas» de Capturas con la «temporada por omisión» materializada para la historia v4 sin backfill; punto de suelta SOLO por nombre — privacidad por defecto); ranking de VELOCIDAD (P3-4: motor puro `speed.ts` compartido cliente-servidor, m/min = km×1000÷minutos con cruce de medianoche ≤12 h y null honesto; `/api/seasons/[id]/speed-ranking` + mini-ranking por jornada + ranking offline sobre el espejo — cero deriva); correlación clima (P3-4: `weatherPerformance`/`windDirectionPerformance` + mejor marca en Estadísticas con panel «Correlación Clima»); rivalidades OPT-IN (campo rival, texto privado de la cuenta); entrenamientos (P3-5: tiradas con grupo por pivote `training_pigeons`, patrón pacientes); cuotas Free 2/4/2 con cierre de jornada liberando cupo; migración aditiva validada con la cadena completa sobre PostgreSQL real + deriva CERO (API de Neon exigió org_id ese día — validación equivalente local documentada); +75 pruebas → suite 1.295 verde |
| 2026-12-09 | **Fase C (v4.29.0)** | ✅ Calendario sanitario anual (HealthProtocol + pivote de grupo; pestaña Prevención con próxima cita y pausa; recordatorios por bot materializados como Notification HEALTH_PROTOCOL idempotentes por `protocol:{id}:{fecha}`, tick de 15 min del workflow del bot); período de retirada (vademécum con días orientativos — antimicrobianos 10 por Zwijnenberg 1992; snapshot `withdrawalDays/withdrawalUntil` en Treatment + índice; compuerta `assertNoWithdrawal` probada bloquea inscripción y libera al vencer, defensiva con historia v4; withdrawal-status por ejemplar; chips y tarjeta «Salud» del perfil); botiquín (MedicationStock Pro con vencimientos ok/expiring/expired y consumo FEFO derivado de los tratamientos en la misma tx); biblioteca ampliada (14 fichas de enfermedad con prevención y temporada + medicamentos con vía y retirada, semilla versionada VADEMECUM_VERSION=2 en el contrato); historia clínica consolidada (`/api/pigeons/[id]/health-summary` sobre el historial permanente); migración aditiva validada en rama efímera de Neon; +70 pruebas → suite 1.220 verde |
| 2026-12-08 | **Fase B (v4.28.0)** | ✅ COI por algoritmo tabular (5 gen., tarjeta del perfil + PDF + cron de recómputo 05:30 UTC); planificador de cruces con recomendación ordenada por COI y explicación por pareja (pantalla Reproducción→ADN); pedigrí de 5 generaciones (UI plegable «Profundidad de línea» + PDF gen 4-5); COI de pareja en el formulario de cría; linajes (tabla catálogo + campo en Pigeon), fenotipo (ojo/plumaje) y cache de COI por pareja con sellos; migración aditiva validada en rama efímera de Neon; +31 pruebas → suite 1.150 verde |
| 2026-12-07 | **Fase A (v4.27.0)** | ✅ i18n ES/EN con selección manual (shell global bilingüizado: Drawer/Dashboard/Configuración; módulos internos por bloques siguientes); Equipo del Palomar completo (invitación por código de un solo uso, permisos server-side, enforcement en capturas + lectura de palomas, notificación al dueño, revocación inmediata, modo cuidador online declarado); esquema base V5 migrado (aditivo/reversible); +69 pruebas → suite 1.119 verde; sandbox QvaPay: sin cambios de código (workflow F9 ya lo cubre; pendiente renovar `QVAPAY_SESSION_TOKEN` — paso manual del dueño) |
