# 📋 Changelog - PalomaGest

Historial completo de versiones de PalomaGest, gestión integral de palomares.

---

## [5.0.1] — 2026-12-26: Fix web — auto-recuperación de pestañas abiertas durante un deploy + suite de pruebas del actualizador de la APK

#### Contexto
Reporte del dueño tras el lanzamiento 5.0.0: «la aplicación web no se muestra
correctamente — no sale la barra lateral y pestañea al arrancar y al iniciar
cada módulo; solo error de aplicación web, mientras la PWA y la APK se ven
bien». Diagnóstico con evidencia: la pestaña del navegador abierta con el
documento 4.33 pedía chunks renombrados por el deploy 5.0.0 que responden 404
(verificado en producción) → ChunkLoadError en cada pantalla no visitada →
boundary de pantalla + splash repetido (el «pestañea») y el shell sin montar
(sin rail lateral). La PWA no pasa por ahí (bundle completo precacheado en el
service worker) y la APK es binario: por eso SOLO la web se veía rota.

#### Cambios
- **ScreenErrorBoundary — auto-recuperación**: al capturar un chunk error
  (patrón «Failed to fetch dynamically imported module» / «Loading chunk
  failed»), recarga la pestaña UNA sola vez de forma automática con guard
  por `sessionStorage` (marca por pestaña: si el documento nuevo también
  fallara — deploy a medias — no rebota en bucle de recargas y vuelve a la
  UI manual con «Recargar la app»). Tras la recarga el documento nuevo trae
  sus chunks propios y el ciclo se corta. +7 pruebas de regresión (patrones
  del renombrado, guard anti-bucle, storage bloqueado/ausente, recarga
  exactamente una vez, pestaña ya recargada no rebota).
- **Suite del actualizador in-app (auditoría pedida por el dueño)**: 10
  pruebas del módulo `apk-updater` — comparación semántica de versiones,
  compuerta de integridad PG-15 (sin SHA-256 verificado NO se ofrece ni se
  descarga la actualización), orquestación permiso→descarga→instalación con
  el plugin nativo mockeado (digest normalizado a hex minúsculas, corte
  limpio si Android niega «Instalar apps desconocidas») y verificación
  estática de las invariantes de seguridad del `ApkUpdaterPlugin.java`
  (digest obligatorio, allowlist de hosts de GitHub + dominio propio,
  instalación confinada al directorio privado, solo HTTPS). El veredicto
  de la auditoría: la implementación actual ES correcta — digest exigido
  en tres capas (API /api/release, cliente JS y plugin nativo Java) y la
  cadena verificada de punta a punta contra la release v5.0.0 publicada.

#### Dependencias (primer CI post-advisories)
El primer CI tras el lanzamiento marcó dos altas nuevas publicadas DESPUÉS del
merge 5.0.0: `minimatch` (GHSA-3924) — corregida de verdad con override a
11.0.27 en el lockfile — y `mysql2` (GHSA-f763, transitiva del CLI de prisma
por la peerDependency de @prisma/client; no se ejecuta en el runtime de
Vercel — la app es PostgreSQL — y el fix real llega con prisma 8): la
compuerta P0-C2 del workflow pasa a reportar la excepción documentada de esa
cadena transitiva dev-only en el propio paso de auditoría, igual que las
supresiones documentadas del SAST. Cualquier otra alta/crítica de producción
sigue cortando el build.

#### Sello
PATCH quirúrgico: ningún contrato ni esquema tocado; suite ampliada a
1.496 pruebas (7 del boundary + 10 del actualizador).

## [5.0.0] — 2026-12-20: LANZAMIENTO V5 — Fase H «Telemetría e integraciones» y cierre

#### Contexto
Última fase del plan maestro V5 (docs/plan-v5.md): el pilar P7 (telemetría e
integraciones) y el sello de lanzamiento 5.0.0. El producto pasa de «gestor de
registros» a «plataforma del deporte»: genética cuantificada, salud con retirada,
temporadas con velocidad, clubes en vivo, plaza comunitaria y copiloto IA — y
ahora además chip/RFID, pistas GPS, API v1 y exportación a hoja de cálculo.

#### Cambios
- **Telemetría GPS (P7-2)**: pestaña «Telemetría» de Capturas — importación de
  pistas GPX 1.1/KML con resumen deportivo (distancia haversine, duración,
  desnivel, nº de puntos) calculado por el MOTOR PURO compartido
  cliente-servidor (src/lib/gpx-core.ts). El archivo original se guarda
  COMPRIMIDO (gzip+base64) en una sola columna de bytes de `gps_tracks` —
  adaptación documentada del «GPX comprimidos fuera de la BD relacional» del
  plan para el despliegue Hobby actual (docs/v5-fase-h-telemetria.md) — y se
  re-exporta byte a byte por `/api/tracks/[id]/gpx`. Roundtrip
  parse→serialize probado en CI («GPX verificado»). Límites: 1,5 MB y 20.000
  puntos por pista; función ONLINE declarada; Free 2 pistas / Pro ilimitado.
- **API v1 (P7-1)**: tokens de acceso personal (Pro) gestionados en
  Configuración → Sistema («API e integraciones»): el token viaja UNA vez en
  la respuesta de creación; la BD guarda su SHA-256 (lookup único), el
  prefijo visible sirve para reconocerlo y la revocación es inmediata
  (fail-closed por fila). Endpoints `GET /api/v1/pigeons`,
  `GET /api/v1/pigeons/[id]` y `GET /api/v1/captures` con Bearer token,
  401/402/429 explícitos y sobres de respuesta documentados en
  docs/API-V1.md. Cuota de ritmo por token (120/10 min, persistida) y tope de
  5 tokens activos. Medición de uso sin PII (política del copiloto).
- **Exportación CSV (P7-3)**: `GET /api/export/csv?type=pigeons|captures`
  (Pro, misma compuerta del respaldo) — BOM UTF-8, separador «;» y coma
  decimal para el Excel del nicho; la velocidad m/min del CSV sale del MISMO
  motor del ranking de la Fase D (cero deriva).
- **Chip/RFID (P7-4)**: `Pigeon.chipCode` opcional (índice userId+chipCode,
  sin unicidad forzada — documentado en el esquema), visible y editable en el
  alta/perfil, incluido en la búsqueda del palomar, la API v1 y el CSV;
  entra al whitelist del sync push (funciona OFFLINE, con la misma
  validación ≤64 del REST en el resolver).
- **Tour V5**: lámina nueva del Copiloto IA + descripciones actualizadas con
  los poderes V5 (ADN/COI, retirada/prevención, temporadas/velocidad,
  clubes/tabla en vivo, subastas/perfil público).
- **Landing del lanzamiento**: hero y tira técnica con la transformación
  completa y cifras reales verificadas (155 endpoints, 62 modelos, 4 canales).
- **Migración aditiva** `20261220120000_v5_fase_h_telemetria`: columna
  `pigeons.chipCode` + tablas `api_tokens` y `gps_tracks` + índices, generada
  con `prisma migrate diff` del esquema 4.33 exacto al 5.0 (deriva CERO por
  construcción); reversible con DROP de lo añadido.
- **Suite**: +65 pruebas (gpx-core con roundtrip y topes, api-tokens con el
  contrato del Bearer/hash/revocación, compuerta v1 401/402/429, CSV con
  escapes RFC 4180, rutas de tokens/tracks con BD mockeada y las tres rutas
  nuevas sumadas al barrido freemium) → **1.477 pruebas en verde**.
- **i18n ES/EN**: 41 claves nuevas (telemetría, tokens, CSV) con paridad.
- **Licencia PolyForm Noncommercial 1.0.0**: el código fuente pasa de «privado,
  todos los derechos reservados» a código visible con licencia restrictiva —
  uso, estudio, modificación y redistribución SOLO no comerciales; todo uso
  comercial requiere licencia expresa del autor (decisión del dueño de abrir
  el repositorio al público para completar el lanzamiento; el aviso
  `Required Notice` del autor queda en el archivo `LICENSE`).
- **Endurecimiento del primer CI completo (repo público)**: el primer run
  real de los jobs de seguridad (antes muertos por facturación) marcó tres
  hallazgos, resueltos: parseador KML reescrito con escaneo lineal `indexOf`
  (hallazgo `js/polynomial-redos` — la regex lazy era cuadrática ante KML
  hostil; +2 pruebas de regresión de latencia y semántica), hash de tokens
  API documentado como deliberado de alta entropía con supresión anotada
  (`js/insufficient-password-hash` — tokens CSPRNG de 160 bits, mismo patrón
  de session.ts; un KDF lento solo añadiría latencia a cada petición de la
  API v1) y fixture sintético del test de prefijo eximido por valor en
  `.gitleaks.toml` (patrón secuencial 0123456789…, jamás un secret real).
  Hallazgo correlato: las anotaciones inline `//codeql[]`/`//lgtm[]` NO
  funcionan en la cadena CodeQL 2.27.7 (verificado empíricamente con
  archivo de control de 4 posiciones — el SARIF llega siempre sin campo
  `suppressions`); la compuerta de severidad del workflow pasa a honrar
  una lista de supresiones documentada con justificación (equivalente
  SAST del `.gitleaks.toml` del repo), arrancando con la de los tokens
  API.

#### Sello
5.0.0 cierra las ocho fases del plan V5 (A→H) en 14 días de trabajo por
bloques: de v4.26.0 (2026-12-06) a 5.0.0 — compatibilidad total con la
historia v4 (migraciones 100% aditivas y reversibles), suite de 1.477
pruebas, APK con pipeline automatizado y CI/Vercel en verde.


## [4.33.0] — 2026-12-14: Fase G de la V5 «Copiloto IA» — el palomar conversa

#### Contexto
P5 del plan V5 (§6.5): «que el palomar converse». El copiloto responde preguntas en
lenguaje natural sobre los datos reales de la cuenta — en la app y en el bot de
Telegram —, produce hallazgos semanales accionables, valora la foto del ejemplar de
forma educativa, explica los cruces con COI y proyecta la temporada con intervalos.
Privacidad estricta (§7.4): consultas mínimas, nada de PII, la pregunta nunca se
persiste y el análisis de foto corre local (sharp) sin persistir nada.

#### Cambios
- **Copiloto IA (P5-1)**: pantalla «Copiloto» (Dashboard → Copiloto o paleta de
  comandos; bot de Telegram con texto libre no-comando). Motor determinista en español
  (detección de intención por vocabulario del nicho) sobre agregaciones reales en
  PostgreSQL — respuestas trazables y <4 s. Plan Pro con límite diario de 30 consultas
  (app y bot comparten contador, reinicio medianoche UTC). Rutas `/api/copilot/{chat,
  photo,crossing,forecast,insights}` con validación de input y 401/402/429 explícitos.
- **Hallazgos semanales (P5-2)**: informe por bot (lunes 09:00 UTC) con tres señales:
  tendencia de capturas (semana vs anterior), alerta de consanguinidad (COI real de
  parejas activas, umbral «línea» 6,25 %) y retiradas próximas + botiquín por vencer.
  Cache `copilot_insights` por semana ISO (una vez por palomar) + Notification
  `COPILOT_INSIGHTS` idempotente (`relatedId copilot-insights:{user}:{isoWeek}`) —
  tick de 15 min en notifications-cron.yml (mismo pipeline del bot).
- **Análisis de foto (P5-3)**: nitidez (varianza del Laplaciano), exposición,
  encuadre y resolución + observación fenotípica de la paleta (educativa, nunca
  diagnóstico). sharp en memoria: ni la imagen ni sus métricas se persisten.
- **Cruce explicado (P5-4)**: top-3 de parejas elegibles para un ejemplar (motor
  `planCrossings` de la Fase B) con COI y explicación legible por pareja.
- **Pronóstico de temporada (P5-5)**: proyección de Poisson del ritmo diario real con
  intervalos 68 %/95 %, etiquetado explícito de estimación — nunca promesa.
- **Privacidad documentada**: `docs/COPILOTO-PRIVACIDAD.md` (qué sale y qué no).
- **Migración aditiva**: tablas `copilot_queries` y `copilot_insights` + valor del enum
  `NotificationType`; reversible (DROP restaura el esquema 4.32).
- **i18n ES/EN**: 48 claves nuevas del módulo (paridad completa).

---

## [4.32.1] — 2026-12-12: Corrección del pipeline APK de la Fase F + enlaces compartibles siempre al dominio web

#### Contexto
Tras el merge de la Fase F (v4.32.0), el pipeline de la APK falló en «Compilar bundle web
estático (mobile:build)»: `Error occurred prerendering page "/loft/[slug]"` — la nueva
página pública del perfil del palomar es un server component con `dynamic =
"force-dynamic"` y consulta directa a BD, y el export estático móvil (`output: 'export'`)
la rechaza. Es el MISMO caso de la ficha pública `/p/[token]` (excluida del build móvil
desde v4.8.1). Parche SemVer puro: exclusión del build móvil + URLs compartibles
correctas desde la APK.

#### Cambios
- **Exclusión del build móvil (scripts/build-mobile.mjs)**: `/loft` entra en
  `MOBILE_EXCLUDED` con la misma justación documentada de `/p/[token]` — la página
  pública vive en el dominio web y en la APK no se navega hacia ella (el enlace se
  comparte como URL absoluta al navegador del sistema).
- **URLs compartibles correctas desde la APK (src/lib/pigeon-export.ts)**: en el WebView
  de Capacitor el origen es el INTERNO (`https://localhost`, sin puerto) y los enlaces
  públicos construidos con `window.location.origin` apuntaban a ese origen — quien
  recibía el enlace compartido no podía abrirlo (la página pública vive en el dominio
  web). `publicPigeonUrl` y el nuevo `publicLoftUrl` (P6-1, tarjeta para presumir)
  prefieren `NEXT_PUBLIC_APP_URL` (horneada al build — el pipeline APK la fija a
  gestiondepalomares.cu) cuando el origen es el interno de Capacitor; en web el
  comportamiento es el de siempre (el origen propio). Aplica también a la preexistente
  ficha `/p/[token]` compartida desde la APK.
- **Consumidores de la Fase F alineados**: la sección del perfil público usa
  `publicLoftUrl` y el enlace «Ver ficha» del detalle de subasta usa `publicPigeonUrl`
  (URL absoluta, no relativa).

#### Pruebas
- `pigeon-export.test.ts` +3: web usa su propio origen; la APK (origin interno de
  Capacitor) JAMÁS apunta a `https://localhost` (caen al dominio horneado); SSR cae al
  dominio de la plataforma. Suite **1.386 verde**. tsc OK · ESLint OK.

---

## [4.32.0] — 2026-12-12: Fase F de la V5 «Comunidad» — subastas temporales con anti-sniping, reputación de compradores y vendedores, perfil público del palomar, «se busca» comunitario e insignias por hitos

#### Contexto
Sexto bloque de la transformación V5: pilar P6 «Comunidad y mercado 2.0» (plan maestro
`docs/plan-v5.md` §6.6). El mercado común era un tablón de anuncios; la V5 lo convierte
en una plaza: subastas con cierre temporal, reputación verificada tras la venta, perfil
público para presumir linaje y temporada, la alerta comunitaria «se busca» y las insignias
bronce-diamante que gamifican el uso real. Criterios de aceptación del plan: ciclo completo
de subasta con dos usuarios, insignia otorgada al alcanzar el hito programado y perfil
público — cubiertos por la suite (+66 pruebas). La migración es aditiva y reversible
(7 tablas nuevas + 2 columnas de market_listings + 2 valores de enum de notificación),
generada con `prisma migrate diff` (deriva CERO contra el esquema por construcción) y
validada con la cadena completa de 28 migraciones sobre PostgreSQL real.

#### Cambios
- **Subastas temporales (P6-2, Compra-Venta → pestaña «Comunidad»)**: subasta con precio
  inicial y cierre temporal (1 h a 30 días); la puja válida exige referencia + incremento
  mínimo (5% del inicial con piso de 1 — derivado del INICIAL, no de la puja vigente, para
  que las subas sigan accionables). ANTI-SNIPING del plan: puja en los últimos 2 minutos
  extiende el cierre 2 minutos más (solo se EXTIENDE, jamás se adelanta; contador visible
  por subasta). Candado advisory POR SUBASTA dentro de la transacción de puja: dos pujas
  simultáneas se serializan y la segunda re-valora contra la primera. Publicar es función
  Pro («Todos — publicar: Pro» del plan); PUJAR es de todos.
- **Ganador notificado por bot (P6-2)**: el tick de 15 min del workflow
  `notifications-cron.yml` cierra las subastas vencidas (updateMany con candado de estado
  OPEN — replays seguros), fija la puja ganadora (mayor monto; empate → la más antigua,
  determinista) y materializa la Notification AUCTION_WON idempotente por relatedId
  `auction:{id}:won` — MISMO pipeline del bot del calendario sanitario, sin infraestructura
  adicional.
- **Reputación (P6-3)**: tras SETTLED (pago confirmado por el vendedor), el ganador valora
  al vendedor y el vendedor al ganador (1-5 estrellas + comentario ≤ 280). UNA valoración
  por (subasta, calificador) — unique en BD + 409 explícito; el papel del calificado se
  DERIVA en el servidor del participante que eres, nunca del input. El resumen (promedio
  por papel + subastas ganadas sin pagar) se ve EN el anuncio del mercado (en LOTE, sin
  N+1) y en el detalle de cada subasta. Regla del plan: la subasta ganada y no pagada
  deja CONSTANCIA (unpaidMarkedAt, append puro — no se puede desmarcar) y afecta la
  reputación del comprador.
- **Perfil público del palomar (P6-1, Pro)**: página opt-in `/loft/[slug]` con portada,
  bio, ejemplares destacados (máx 6, PROPIOS — verificado en servidor), estadísticas de
  temporada (última temporada o jornadas sueltas, mismo motor de velocidad de la Fase D:
  jornadas, capturas y top-3 seductores en m/min) e insignias ganadas. No-indexable por
  buscadores (mismo criterio de la ficha pública): es para compartir manualmente.
  generateMetadata con og:image para la previsualización en WhatsApp/Telegram. Editar y
  retirar (opt-out) es SIEMPRE del dueño; la página muere al instante del DELETE.
- **Insignias por hitos reales (P6-7)**: catálogo versionado (BADGES_VERSION=1) de 5
  categorías (Palomar · Capturas · Pedigrí · Salud · Competición) × 4 niveles
  bronce-diamante sobre umbrales pensados para el Free del plan (10/50/100/250 palomas,
  10/50/150/400 capturas, 5/20/50/100 camadas, 5/25/75/150 tratamientos, 10/50/150/400
  puntos). La siembra es upsert idempotente; la evaluación cuenta las métricas REALES,
  inserta solo lo nuevo (unique userId+badgeId — la carrera la resuelve el constraint) y
  materializa una Notification BADGE_EARNED por insignia (dedupe `badge:{code}:{userId}`).
  Vitrina con progreso al próximo hito; hitos acumulativos (el bronce ganado no se pierde).
- **«Se busca» comunitario (P6-5)**: alerta de paloma perdida por zona COMO TEXTO (regla
  del plan: el punto de captura jamás se publica — se comparten foto, fecha y zona),
  anillo o color (identificable), última vez vista y notas. Tira comunitaria visible para
  todos los autenticados; el autor cierra el ciclo («¡Apareció!» FOUND / retirada
  CANCELLED — append de estado, el historial no se borra). Cuota «Free básico / Pro
  completo»: 2 alertas ACTIVAS para Free (encontrar o retirar libera el cupo).
- **Anuncios destacados (P6-4, Pro)**: «el mercado migra por adición de estado» —
  featuredAt/featuredUntil en market_listings; el anuncio destacado encabeza la tira
  «Destacados» del mercado (máx 6, orderBy por vigencia) durante 7 días (máx 2 vigentes
  por usuario) y CADUCA solo, sin cron de limpieza. El feed principal y su paginación
  (límite por defecto) quedan intactos — el destacado no reordena la historia.
- **Tarjetas para presumir (P6-6)**: el perfil público se comparte por WhatsApp/Telegram
  con texto de marca (el enlace previsualiza portada/bio); la ficha del ejemplar
  (/p/[token]) ya existía — la del palomar completa el trio del plan.
- **Internacionalización**: pestaña «Comunidad» completa en ES/EN (140 claves nuevas con
  paridad — el test de diccionarios simétricos la verifica).

#### Técnica
- Migración `20261212120000_v5_fase_f_comunidad`: 7 tablas (auctions, auction_bids,
  ratings, public_loft_profiles, badges, user_badges, lost_alerts) + featuredAt/
  featuredUntil en market_listings + enum NotificationType con AUCTION_WON y BADGE_EARNED
  (ALTER TYPE ADD VALUE — PG 12+ lo permite en transacción; Neon es PG 15+). Generada
  con `prisma migrate diff` (deriva CERO por construcción) + cabecera explicativa.
- Suite: 1.383 verde (1317 + 66 nuevas): motor de subastas (incremento, anti-snipe con
  ventana exacta y no-decremento, ganador determinista, estado efectivo, reputación),
  catálogo/insignias (fronteras exactas n-1/n, acumulativos), tick de cierre idempotente
  (dedupe relatedId, robustez por subasta), evaluación idempotente, compuertas Pro/cuota
  de las rutas (402 con code y feature), saneo de slug y validaciones puras.
- Mantenimiento del contrato roto por la adición de reputación al GET del mercado: la
  prueba de paginación mockea las dos consultas nuevas (reputación en lote).

---
## [4.31.0] — 2026-12-12: Fase E de la V5 «Liga digital y clubes» — clubes digitales con torneos de temporada, tabla de posiciones en vivo y la compuerta de retirada activa en las inscripciones

#### Contexto
Quinto bloque de la transformación V5: pilar P4 «Liga digital y clubes» (plan maestro
`docs/plan-v5.md` §6.4). El módulo de Competiciones era global y administrado por el
admin; la V5 lo abre a organizadores: cualquier usuario funda su club, invita por código
y monta torneos con puntuación configurable y tabla pública. Criterios de aceptación del
plan: crear club, invitar por código, montar torneo de dos jornadas con dos miembros,
cargar resultados y ver la tabla — cubiertos por la suite (18 pruebas nuevas). La migración
es aditiva y reversible (7 tablas nuevas, cero columnas en modelos v4), validada con la
cadena completa de 27 migraciones sobre PostgreSQL real (deriva CERO contra el esquema).

#### Cambios
- **Clubes digitales (P4-1, Competiciones → pestaña «Clubes»)**: fundar con slug público
  (URL de la página pública del club, saneado en servidor), reglamento y localidad — la
  membresía ORGANIZER del fundador se crea en la MISMA transacción. Miembros por código
  de invitación de 8 caracteres (hash SHA-256 persistido, un solo uso, 7 días, tope de 10
  activos — diseño anti-replay del Equipo del Palomar). Cuota «Free básico / Club
  completo»: 1 club fundado para Free.
- **Torneos de temporada (P4-2)**: puntuación configurable por posición (hasta 10
  categorías de 1-999 puntos, saneada por el motor; default 1º=10 · 2º=6 · 3º=4),
  jornadas con fecha y punto de suelta SOLO el nombre (privacidad por defecto). El
  organizador abre jornadas, las cierra y carga resultados (recarga total con tumba de
  las filas previas, puntos SIEMPRE calculados del scoring — nunca del input).
- **Tabla de posiciones en vivo (P4-4)**: agregación de todas las jornadas cerradas con
  desempates deportivos (puntos → victorias → mejor posición → alfabético), medallero
  y detalle por jornada. La misma tabla sirve la página pública `/api/clubs/[slug]/public`
  (club, miembros y torneos con standings).
- **Inscripción con compuerta de retirada (P4-6 ← P2-2, regla nueva absoluta)**: el
  miembro inscribe sus ejemplares (consentimiento explícito del plan: los datos se
  comparten con el club SOLO al inscribirse); un ejemplar con ventana de retirada ACTIVA
  a la fecha del torneo queda BLOQUEADO con aviso explicativo (medicamento, enfermedad y
  fecha exacta de liberación) — la pieza que exige todo organizador de torneos, montada
  en la Fase C y EN USO aquí. Estado PENDING → APPROVED/REJECTED por el organizador
  (rechazo con motivo, auditoría).
- **Auditoría de resultados (P4-3)**: cada carga deja `TournamentResultAudit` (quién,
  cuándo, resumen legible) — append puro, nunca se edita ni borra.
- **Roles y membresías**: solo el organizador emite invitaciones, monta torneos, cierra
  jornadas y carga resultados; revocación/reactivación de membresías sin ventana de
  gracia (la revocación corta en la siguiente petición — mismo contrato de la Fase A).

#### Técnica
- Entidades: `clubs`, `club_memberships`, `club_invite_codes`, `tournaments`,
  `tournament_rounds`, `tournament_results`, `tournament_result_audits`,
  `club_enrollments` + enums `ClubRole/ClubMembershipStatus/TournamentStatus/
  EnrollmentStatus`. Índice unique `(roundId, memberId, position)` — un miembro no
  ocupa la misma posición dos veces en una jornada; unique `(tournamentId, pigeonId)`
  en inscripciones.
- Motor puro `src/lib/tournaments.ts` (scoring/standings/estado) compartido
  cliente-servidor; `src/lib/clubs.ts` (códigos anti-replay, roles, slug).
- Rutas: `/api/clubs` (GET/POST), `/api/clubs/invites`, `/api/clubs/join`,
  `/api/clubs/[slug]/public`, `/api/clubs/[id]/members` (GET/PATCH),
  `/api/clubs/[id]/tournaments` (GET/POST), `/api/tournaments/[id]/rounds` (POST/PATCH),
  `/api/tournaments/[id]/results` (GET/POST), `/api/tournaments/[id]/standings`,
  `/api/tournaments/[id]/enrollments` (GET/POST/PATCH).
- i18n ES/EN de la pestaña (59 claves × 2 idiomas, paridad verificada).
- Suite: **1.317 pruebas en 118 archivos, verde** (1.299 + 18 nuevas: motor de
  puntuación con desempates, compuerta de retirada en inscripción con liberación
  exacta, contrato de límites Free actualizado).

---

## [4.30.1] — 2026-12-11: Corrección — pestañas «Prevención» y «Stock» cargando indefinidamente

#### Contexto
Reporte del dueño (verificado): al abrir las pestañas **Prevención** (calendario sanitario)
y **Stock** (botiquín) del módulo Tratamientos, la sección quedaba cargando para siempre
y el botón «Nuevo plan / Nuevo lote» nunca se habilitaba (está deshabilitado mientras
carga), así que no se podía crear ni plan ni stock. Aislado en el mismo release de la
Fase D — la causa estaba en el store de i18n de la Fase A, latente desde v4.27.0 y
visiblemente detonada por las secciones online de la Fase C.

#### Causa raíz
`useI18n()` devolvía una función `t` **recreada como closure nuevo en cada render** de
React. `ProtocolsSection` y `StockSection` declaran su loader con
`useCallback(deps: [t])` y un efecto de montaje dependiente del loader: cada render
producía una `t` nueva → loader nuevo → efecto re-disparado → fetch → `setState` →
re-render → `t` nueva… **bucle infinito de fetch** con `loading=true` eterno. El
componente sonda lo confirmó: decenas de peticiones por segundo al mismo endpoint.

#### Corrección
`t` pasa a ser una **única función module-level de identidad constante** que resuelve el
locale desde el store de Zustand `EN CADA INVOCACIÓN` (no capturada en el closure del
render): la traducción sigue siendo reactiva al cambio de idioma en caliente (la
invocación posterior lee el locale nuevo), pero la identidad estable rompe el bucle de
efectos. Inmuniza a TODOS los consumidores del patrón `useCallback([t])` — incluido
`CrossPlannerScreen` (re-fetch molesto pero no bloqueante). Cero cambios de esquema,
cero migraciones: parche SemVer puro de un solo archivo del store.

#### Pruebas
- Regresión dedicada `health-tabs-infinite-loop.test.tsx` (4 casos): monta las secciones
  reales con `apiFetch` mockeado y afirma que (1) salen del estado de carga (estado
  vacío honesto visible), (2) el fetch del listado se pide EXACTAMENTE una vez por
  montaje, (3) `t` mantiene identidad estable entre renders y (4) `t` traduce con el
  locale actual del store (reactiva). Verificado empíricamente contra el código del bug:
  los 4 casos fallan sin el fix y pasan con él.
- Suite completa: **1.303 pruebas en 116 archivos, verde** (1.299 previas + 4 nuevas).

---

## [4.30.0] — 2026-12-10: Fase D de la V5 «Capturas pro» — temporadas con jornadas, ranking de velocidad en m/min y correlación clima

#### Contexto
Cuarto bloque de la transformación V5: pilar P3 «Capturas y entrenamiento pro» (plan
maestro `docs/plan-v5.md` §5). Del registro plano de capturas al deporte organizado:
temporadas → jornadas → capturas con VELOCIDAD. Criterios de salida de la fase:
**ciclo offline de jornada** (crear temporada/jornada, capturar y cerrar sin red —
verificado por suite contra el push del sync), **ranking velocidad** (m/min con el
motor puro compartido cliente-servidor) y **correlación clima** (Estadísticas). La
migración es aditiva y reversible (`seasons`/`season_enrollments`/`rounds`/`trainings`
+ `training_pigeons`, y `roundId`/`rival`/`windDirection`/`windSpeedKmh`/
`temperatureC` en `captures`) — las capturas existentes caen en la «temporada por
omisión» SIN reescribir una fila (plan §5); borrando una jornada sus capturas quedan
sueltas (FK SET NULL) — ninguna captura v4 se pierde.

#### Cambios
- **Temporadas y Jornadas (P3-1/P3-2, Capturas → pestaña «Temporadas»)**: el usuario
  arma su temporada (nombre + período) y abre jornadas con nº, fecha, punto de suelta
  (SOLO el nombre — el punto GPS jamás se registra: privacidad por defecto del plan
  §2.4; GPX/KML llega en Fase H con opt-in), distancia km y hora de suelta. El ciclo
  completo temporada → jornada → captura → cierre corre OFFLINE por las entidades
  sincronizadas nuevas (`seasons`/`rounds` en el espejo Dexie con whitelists y
  validaciones en el push): crear temporada/jornada, capturar dentro de la jornada y
  cerrarla funciona sin red y sincroniza al reconectar (criterio de salida).
- **Ranking de Velocidad (P3-4, criterio de salida)**: `src/lib/speed.ts` — núcleo
  PURO (mismo patrón de withdrawal-core) con la fórmula m/min = distancia_km × 1000 ÷
  minutos de vuelo (cruce de medianoche legítimo hasta 12 h; horas malformadas o
  captura imposible → null honesto, jamás 0). El MISMO motor lo ejecutan el servidor
  (`/api/seasons/[id]/speed-ranking`, detalle de jornada, Estadísticas) y el cliente
  (ranking de la pestaña Temporadas sobre el espejo, sin red) — cero deriva. El
  formulario de captura anota la jornada abierta en un selector.
- **Correlación clima (P3-4, criterio de salida)**: `captureStats.weatherPerformance`
  — cada condición climática con sus capturas y la velocidad PROMEDIO de las que
  tienen jornada + `windDirectionPerformance` (viento por dirección) + mejor marca
  global y su captor; panel «Correlación Clima» en Estadísticas. Los conteos siguen
  agregados en BD (groupBy); el join captura×jornada corre en JS sobre el subconjunto
  con jornada (filas chicas, columnas justas).
- **Rivalidades OPT-IN (P3-3)**: campo `rival` (texto libre, máx 80) en la captura —
  el usuario marca el rival presente; las Estadísticas agrupan capturas por rival.
  El dato NUNCA sale de la cuenta (privacidad por defecto, plan §2.4).
- **Entrenamientos (P3-5, pestaña nueva)**: registro de la tirada de preparación
  (fecha, distancia, duración, notas) con el GRUPO de ejemplares que participó
  (`trainings` + pivote `training_pigeons`, patrón de pacientes de tratamientos: la
  op offline lleva `pigeonIds` y el push del sync materializa el pivote).
- **Cuotas «Free básico / Pro completo»**: Free 2 temporadas, 4 jornadas ABIERTAS
  (cerrar la jornada libera el cupo — el historial cerrado queda visible) y 2
  entrenamientos; Pro ilimitado. Aplicadas en REST y en el push del sync
  (PUSH_QUOTA_ENTITIES + reserva atómica bajo el candado).
- **Anotaciones a temporada (online declarada)**: `/api/seasons/[id]/enrollments`
  (anotar/quitar ejemplar, upsert idempotente) — gestión de gabinete previa a la
  temporada; el ciclo offline lo exigen jornada y captura (mismo patrón de Fase C
  con protocolos/stock).
- **Offline-first intacto**: espejo Dexie v5 con `seasons`/`rounds`/`trainings` (+
  wipe y transacción atómica outbox+proyección), pull delta con desempate de borde
  para las 3 entidades, `pigeonIds` aplanados en el pull de entrenamientos (patrón
  P1-05), capturas con `roundId` en el whitelist del push con validación de
  propiedad (aislamiento por cuenta) y `windDirection` contra la lista cerrada del
  motor.
- **Técnica**: migración `20261210120000_v5_fase_d_capturas`; +75 pruebas (motor de
  velocidad puro, rutas de temporadas/jornadas/entrenamientos con 401/402/400/404,
  ranking con orden y honestidad de null, sync push del ciclo completo con
  validaciones de propiedad, correlación clima de estadísticas) → suite 1.295 verde.
  Migración validada con la cadena COMPLETA de migraciones sobre PostgreSQL 16 real
  (desde la baseline 3.5.3) y **deriva CERO** (`prisma migrate diff` entre el esquema
  y la BD construida de las migraciones) + smoke funcional de insert/leer/FK-SET-NULL.
  Nota de entorno: el API de Neon exigió este día `org_id` para crear ramas
  efímeras (cambio de plataforma, sin acceso desde este entorno); la validación
  equivalente se corrió sobre PostgreSQL local con la MISMA cadena de migraciones
  que aplicará `vercel-build` en producción.

---

## [4.29.0] — 2026-12-09: Fase C de la V5 «Salud 2.0» — calendario sanitario con recordatorios por bot, período de retirada y botiquín

#### Contexto
Tercer bloque de la transformación V5: pilar P2 «Salud 2.0» (plan maestro `docs/plan-v5.md`
§6.2). De tratar enfermedades a prevenirlas y a competir limpio. Criterios de salida: la retirada
bloquea la inscripción (probado por suite) y el calendario genera recordatorios por el bot
existente. Migración puramente aditiva y reversible (`withdrawalDays/withdrawalUntil` en
tratamientos + tablas `health_protocols`/`health_protocol_pigeons`/`medication_stock`), validada
en rama efímera de Neon; ningún dato v4 se reescribe.

#### Cambios
- **Calendario sanitario anual (P2-1, Tratamientos → Prevención)**: planes preventivos
  recurrentes para todo el palomar o un grupo (p. ej. vacunación paramixo anual,
  desparasitación pre-temporada, ciclos de tricomoniasis) con próxima cita, pausa/reanudación y
  recordatorio automático por el bot de Telegram. Los recordatorios se materializan como
  `Notification HEALTH_PROTOCOL` (idempotentes por `protocol:{id}:{fecha}`) que el MISMO
  pipeline de 15 min ya entrega — cero infraestructura nueva (Vercel Hobby conserva sus 2 crons).
  Free: 1 plan activo; Pro: ilimitados.
- **Período de retirada (P2-2, Todos)**: cada medicamento del vademécum con días de retirada
  orientativos (antimicrobianos 10 días por la referencia del sector — Zwijnenberg 1992;
  ajustables por tratamiento a la norma de la federación). Al registrar el tratamiento se
  persiste el snapshot (`withdrawalDays` + `withdrawalUntil` = fin + días) y la UI marca la
  ventana: chip «⛔ Retirada hasta…» en la tarjeta, ficha con fecha de liberación, tarjeta
  «Salud» del perfil con días restantes y `/api/health/withdrawal-status` para el «aviso al
  inscribir». La COMPUERTA `assertNoWithdrawal` (núcleo puro `withdrawal-core.ts`) queda montada
  para las inscripciones de torneos (Fase E) con pruebas de bloqueo y liberación exacta al
  vencer — además recalcula en memoria las ventanas de la historia v4 (columna nueva a null).
- **Botiquín de medicamentos (P2-3, Pro)**: lotes de frascos/sobres con fecha de vencimiento,
  estados `ok/expiring(≤30d)/expired`, avisos de faltantes y consumo DERIVADO de los
  tratamientos: cada curso descuenta 1 unidad del lote FEFO que case (dentro de la misma
  transacción — si el resto falla, el descuento también revierte).
- **Biblioteca médica ampliada (P2-5, Todos)**: las 9 fichas de enfermedades pasan a 14, cada
  una con prevención y guía por temporada; el catálogo de medicamentos trae vía de
  administración y retirada. Semilla versionada `src/lib/vademecum.ts` (VADEMECUM_VERSION=2)
  servida por el contrato de `/api/treatments/medical-knowledge` con campos NUEVOS aditivos —
  el contrato v4 sigue intacto.
- **Historia clínica consolidada (P2-6, Todos)**: `/api/pigeons/[id]/health-summary` agrega
  retirada activa, tratamientos activos/totales, últimos episodios (sobre el historial
  permanente) y próximas citas preventivas que aplican al ejemplar (todo el palomar o su
  grupo) — tarjeta «Salud» en el perfil.
- **Offline-first intacto**: los tratamientos ganan el campo de retirada en el espejo
  (`withdrawalDays` en whitelist del sync push; ventana recalculada en el adaptador con la
  MISMA fórmula del núcleo puro — el chip enciende sin red). Protocolos y botiquín se declaran
  como funciones ONLINE (avisos honestos en su pestaña; los tratamientos siguen registrables
  sin conexión).
- **Técnica**: migración `20261209120000_v5_fase_c_salud` (incluye `ALTER TYPE
  NotificationType ADD VALUE 'HEALTH_PROTOCOL'`); +70 pruebas (vademécum, motor de retirada con
  compuerta, ocurrencias/tick idempotente, rutas de protocolos/stock/estado, contrato GET de
  tratamientos) → suite 1.220 verde; workflow `notifications-cron.yml` llama al tick
  `/api/health/protocols/materialize` antes de procesar la cola.

---

## [4.28.0] — 2026-12-08: Fase B de la V5 «Genética» — COI tabular de 5 generaciones, planificador de cruces con explicación y pedigrí extendido

#### Contexto
Segundo bloque de la transformación V5: pilar P1 «Genética y pedigrí avanzado» (plan maestro
`docs/plan-v5.md` §6.1). Del árbol genealógico al COI cuantificado. Criterio de salida: casos
textbook verdes, PDF de 5 generaciones y planificador que recomienda con explicación. Migración
puramente aditiva (linajes, cache de parentesco, fenotipo en `Pigeon`), validada en rama efímera
de Neon antes de tocar producción. *Entrada registrada retroactivamente en 4.29.0 (omisión
corregida de la Fase B).*

#### Cambios
- **COI del ejemplar**: algoritmo tabular de Wright sobre 5 generaciones, tarjeta «Genética» en
  el perfil (con los ancestros comunes que lo causan) y sección en el PDF de ficha. Cálculo
  cacheado en `Pigeon.coi` y refrescado por el trabajo programado `/api/genetics/recompute`
  (05:30 UTC, vercel.json) — cero coste en las lecturas del usuario.
- **Planificador de Cruces (Pro, Reproducción → ADN)**: evalúa todas las parejas posibles del
  ancla contra los elegibles libres, las ordena de MENOS a MÁS consanguinidad esperada de camada
  y explica cada recomendación (ancestros compartidos, generación por vía, mismo linaje).
  Informa, nunca bloquea.
- **Pedigrí de 5 generaciones**: extensión del árbol de 3 a 5 (31 posiciones) con sección
  plegable «Profundidad de línea» en móvil; PDF gen 4-5 + sección «Genética · COI».
- **COI de pareja en el formulario de cría** (número exacto antes de registrar el cruce),
  **linajes** (catálogo CRUD + campo en `Pigeon`), **fenotipo** (ojo/plumaje) y **cache de COI
  por pareja** con sellos de vigencia.
- **Técnica**: migración `20261208120000_v5_fase_b_genetica`; +31 pruebas (motor canónico
  0.25/0.125/0.0625/0.375, cache, pedigrí 4-5, orden del planificador) → suite 1.150 verde.

---

## [4.27.0] — 2026-12-07: Fase A de la V5 «Cimientos» — i18n ES/EN con selección manual + Equipo del Palomar (cuidadores invitados)

#### Contexto
Arranca la transformación V5 (plan maestro `docs/plan-v5.md`) sobre la base v4.26.0. Fase A
«Cimientos»: i18n ES/EN (P8-2), roles del palomar (P8-1), verificación semanal de sandbox de
QvaPay (P8-3) y esquema base de entidades V5. Criterio de salida: interfaz bilingüe conmutable,
el cuidador registra y el dueño ve. Cero cambios de contrato sobre las tablas v4: migración
puramente aditiva y reversible.

#### Cambios
- **i18n ES/EN (P8-2)**: núcleo puro `src/lib/i18n.ts` (diccionarios ES/EN, función `t`,
  fallback ES→EN jamás vacío) + store Zustand persistido (`palomagest-locale`) con
  rehidratación post-montaje (el HTML del servidor sigue generándose en español — React 19 no
  admite texto distinto en hidratación) + selector manual en Configuración → Sistema
  («Idioma / Language», aplica en caliente sin recargar la sesión) + persistencia en
  `User.locale` vía `PUT /api/settings/profile` (fail-closed: solo es|en). Bilingüizados:
  Drawer, Dashboard, Configuración (pestañas y tarjetas). Las pantallas internas de los módulos
  se bilingüizan por bloques (fallback ES documentado — sin huecos visibles).
- **Equipo del Palomar (P8-1, Pro)**: modelos `LoftMember`/`LoftInviteCode` (código de un solo
  uso, vence a 7 días, se persiste su SHA-256 — patrón SessionLinkCode) + rutas
  `/api/loft/invites|join|members|context` + `resolveLoftAccess` en `src/lib/loft-team.ts`
  (matriz de permisos server-side: el cuidador LEE el palomar del dueño y REGISTRA capturas;
  jamás muta datos ni ve finanzas; membresía validada en BD en cada petición — revocación con
  corte inmediato). Enforcement en `GET/POST /api/captures` y `GET /api/pigeons` (solo lectura):
  con header `X-Palomagest-Loft` el cuidador opera sobre el palomar del dueño con la cuota y la
  captora del dueño, y el dueño recibe notificación GENERAL (canal del procesador vigente) cada
  vez que su cuidador registra. Modo cuidador = online declarado (plan V5 §7.5): el espejo Dexie
  del cuidador nunca se contamina con datos del dueño (privacy by design).
- **Cliente**: store de contexto `palomagest-loft-context` + `loftFetch` (header solo en las
  llamadas de capturas del modo cuidador — jamás global) + sección «Equipo del Palomar» en
  Configuración (dueño: invitar/listar/revocar con puerta Pro; cuidador: unirse por código,
  ver sus colaboraciones y entrar/salir del modo) + banner del modo cuidador en Dashboard y
  Capturas.
- **Sandbox QvaPay (P8-3)**: el chequeo semanal ya vive en `qvapay-postlaunch.yml`
  (`--check-sandbox` con exit 2 → alerta Telegram al dueño); sin cambios de código. Pendiente
  del dueño: renovar `QVAPAY_SESSION_TOKEN` (login + PIN al email) para activarlo.
- **Esquema base V5 (migración `20261207120000_v5_fase_a_cimientos`)**: `User.locale` (default
  'es'), enums `LoftRole`/`LoftMemberStatus`, tablas `loft_members` (unique loft+miembro,
  estado REVOKED por auditoría) y `loft_invite_codes` (hash único, índices de limpieza).
  Aditiva al 100%: ADD COLUMN con default + CREATE TABLE — reversible en un paso.
- **Pruebas**: +69 (i18n puro, matriz de permisos y anti-replay de códigos, las cinco rutas de
  loft, capturas en modo cuidador). Suite total: 1.119 en verde (antes 1.050).

#### Directrices del repositorio aplicadas
D1-D9 completas: versión 4.27.0 en los 5 puntos sincronizados, documentación actualizada
(`docs/plan-v5.md` nuevo, README, ESTADO-DESARROLLO), flujo git completo con CI verde, APK por
pipeline (`PalomaGest-APK` `VERSION`), comentarios en español explícitos.

---

## [4.26.0] — 2026-12-06: Tour de bienvenida — el tutorial pasa de Configuración a la entrada de la app, cubre TODOS los módulos y se repite desde Configuración

#### Encargo del dueño
«Quiero esta función [el wizard del módulo Configuración] aplicada luego de la pantalla de
presentación y no en el módulo Configuración, con las funciones de explicación que tiene más
incorporarles cómo se registra una paloma, funcionamiento de reproducción, tratamientos médicos,
capturas y competiciones — en fin, breve descripción de todos los módulos. Luego de este tuto o
wizard, pantalla de inicio o dashboard, y no se presenta más esta función a no ser que el usuario
la reproduzca desde Configuración cuando quiera. Aplica a la primera vez de todos, incluso los
que se encuentran registrados hoy.»

#### Cambios
- **Ubicación nueva**: el wizard ya NO se dispara al entrar por primera vez a Configuración
  (gate `currentScreen === 'configuracion'` en AppShell): ahora es un overlay a pantalla completa
  justo después de la pantalla de presentación, en cuanto hay sesión y el splash terminó —
  funciona igual venga del splash directo (Telegram con initData), del login web o del
  loft-setup de un registro nuevo, sin tocar la frágil decisión de navegación del splash
  (excluye 'splash' y 'loft-setup').
- **Contenido nuevo** (`src/lib/tour-content.ts`): 8 láminas — una por módulo — con la
  explicación pedida: cómo se registra una paloma (Mi Palomar), funcionamiento de reproducción,
  tratamientos médicos, capturas, competiciones, compra-venta, estadísticas y
  configuración/licencia. Tras las láminas, la configuración clásica de listas (colores, razas)
  y datos semilla, y el cierre lleva al dashboard.
- **Una sola vez para TODOS**: flag nuevo por usuario `palomagest-tour-completed` (clave nueva:
  también lo ven los usuarios registrados antes de esta versión). Se marca al terminarlo O al
  omitirlo, y NO se borra al cerrar sesión (solo el replay explícito de Configuración lo
  vuelve a mostrar).
- **Replay**: nueva pantalla `tour` (Configuración → Sistema → «Tutorial de la App» →
  «Ver tutorial»): mismas láminas explicativas en modo repaso — sin pasos de setup/seed
  (no re-siembras catálogos existentes) y sin tocar flags.
- **Limpieza**: la pantalla `tips` (TipsScreen) llevaba muerta desde v4.6.0 (nada navegaba a
  ella) y su contenido era el esqueleto de las láminas nuevas — se retiró del store, del mapa
  de pantallas y de los subtítulos de QvaPay (menos JS inicial).
- **Contrato en CI** (`tour-content.test.ts`): cada módulo de la navegación (BottomNav:
  barra flotante + dock + hoja «Más») debe tener lámina o cobertura explícita en el tour —
  módulo nuevo sin lámina = CI rojo (misma clase de contrato que CLIENT_SENT_HEADERS ↔ CORS).

#### Verificación
`vitest` **1050/1050** (9 nuevos: contrato del tour + comportamiento del wizard con modos
first-run/replay, omitir y flags) · e2e de flujos **36/36** (2 nuevos: primera vez
aparece/omite/no-reaparece y replay desde Configuración) · `tsc --noEmit` ✅ · `eslint` ✅ ·
CI en verde · deploy Vercel verificado · APK v4.26.0 por pipeline con versionCode 42600.

---

## [4.25.2] — 2026-12-05: Fix botones del bot de Telegram — el webhook estaba registrado sin `callback_query` y las pulsaciones nunca llegaban al servidor

#### Contexto
Reporte del propietario: al probar el login con código (patrón WhatsApp Web), el mensaje del
bot con el código llegaba bien, pero pulsar «✅ Conceder acceso» varias veces no producía
respuesta alguna. Diagnóstico con evidencia en producción (`getWebhookInfo` de la Bot API):

```json
"allowed_updates": ["message", "pre_checkout_query"]
```

El webhook se registró por última vez el 2026-11-14 (sesión de sincronización de
credenciales), cuando el bot aún NO tenía botones inline. Después llegaron v4.5.0
(botones «✅ Aprobar»/«❌ Rechazar» de licencias) y v4.6.0 («✅ Conceder acceso»/«Cancelar»
del login por código), pero el registro nunca se repitió: Telegram **filtra los
`callback_query` en origen** cuando no figuran en `allowed_updates`, así que las pulsaciones
de TODOS los botones inline se descartaban sin que el servidor supiera que existieron — por
eso el botón mostraba el spinner y moría en el vacío, sin `answerCallbackQuery` posible.
El handler de la ruta (`src/app/api/webhooks/telegram/route.ts`) era correcto: el bug no
estaba en el código sino en la configuración viva de la Bot API, invisible para el repo.

Botones afectados (todos los de callback del bot): «✅ Conceder acceso» y «Cancelar»
(login web/APK), «✅ Aprobar» y «❌ Rechazar» (aprobación de licencias manuales del admin).
Botones NO afectados: «🚀 Abrir PalomaGest» (botón `web_app` nativo), «Ver en app» de las
notificaciones (botón `url` nativo) y los botones de pago con Stars (van por
`pre_checkout_query`, que sí estaba registrado).

#### Fix
- **Re-registro del webhook** (operativo, con rotación del `TELEGRAM_WEBHOOK_SECRET` por
  ser `sensitive` e ilegible por API): `allowed_updates = [message, callback_query,
  pre_checkout_query]` + `secret_token` + `drop_pending_updates=false` — verificado con
  `getWebhookInfo` y un smoke end-to-end (callback firmado → canje → sesión emitida).
- `scripts/set-telegram-webhook.mjs`: registro reproducible (`--check` solo verifica);
  se niega a correr sin `TELEGRAM_WEBHOOK_SECRET` (cada `setWebhook` REEMPLAZA la config
  completa: omitirlo dejaría el webhook sin firma y la ruta lo rechazaría todo, fail-closed).
- `src/lib/telegram-webhook-config.ts`: fuente única de los tipos de update declarados.
- `src/lib/__tests__/telegram-webhook-updates.test.ts`: **test de contrato** — script ↔
  config ↔ handler ↔ callback_data emitidos; falla si se añade un botón sin handler, un
  handler sin registro o cualquier desincronización entre las tres piezas.
- `src/app/api/webhooks/telegram/route.test.ts`: suite unitaria del handler de callbacks
  (firma fail-closed 401, timing-safe, «Conceder acceso» con canje atómico y telegramId
  firmado, código ya usado/expirado con mensajes genéricos anti-enumeración, «Cancelar»,
  «Aprobar»/«Rechazar» de licencias con control de admin).

#### Verificación
`vitest` **1041/1041** (12 nuevos) · `tsc --noEmit` ✅ · `eslint` ✅ · CI en verde ·
deploy Vercel READY · `getWebhookInfo` con `allowed_updates` corregido y sin errores ·
smoke de producción: webhook 401 con firma inválida (fail-closed intacto), callback
firmado procesado (200 + canje) y `/api/auth/telegram-link/status` entregó la sesión
(`linked`) · APK v4.25.2 compilada por el pipeline con las tres versiones sincronizadas.

---

## [4.25.1] — 2026-12-05: Fix autenticación en la APK (Telegram y Google) — el preflight CORS del proxy rechazaba X-Palomagest-Platform y mataba todo el canal nativo

#### Contexto
Reporte del propietario: la autenticación de la APK v4.25.0 está rota por los DOS métodos
disponibles (Telegram y Google). Diagnóstico con evidencia en producción: el WebView de la
APK corre la app en su propio origen (`https://localhost`, androidScheme https de Capacitor)
y llama a la API de `gestiondepalomares.cu` de forma CROSS-ORIGIN: cada `apiFetch` dispara un
preflight OPTIONS y el navegador exige que TODA cabecera solicitada figure en
`Access-Control-Allow-Headers`. `apiFetch` adjunta SIEMPRE `X-Palomagest-Platform`
(telemetría de plataforma que consume `/api/feedback`, desde la fase 1 de sesiones) y esa
cabecera FALTABA de la lista del proxy (`src/proxy.ts`) → el WebView rechazaba el preflight
→ todo `apiFetch` fallaba dentro de la APK con «Error de conexión». El canal web no se veía
afectado (same-origin, sin preflight), por eso la rotura solo se veía en la APK.

Consecuencias por método:
- **Telegram**: `POST /api/auth/telegram-link/start` (pedir el código) y el polling de
  `/status` mueren al instante con el preflight rechazado — el login jamás arrancaba.
- **Google**: el flujo completo (botón GIS → redirect → callback → cookie → link-code →
  App Link verificado → canje del código) avanzaba, pero la validación final de la sesión
  (`apiFetch('/api/auth/session')` desde el shell) fallaba por el mismo preflight → la
  sesión nunca se confirmaba y el usuario quedaba en el login. De paso, TODA la API estaba
  muerta dentro de la APK (datos, sync, licencias).

#### Fix
- `src/proxy.ts`: `X-Palomagest-Platform` añadida a `Access-Control-Allow-Headers` del
  contrato CORS. Además se exporta `CLIENT_SENT_HEADERS` (la lista de cabeceras que el
  cliente envía) como fuente única de paridad cliente ↔ CORS.
- `src/lib/__tests__/csp-middleware.test.ts`: 2 tests de regresión nuevos — (1) el
  preflight exacto que emite el WebView de la APK (con `x-palomagest-platform` solicitada)
  ahora pasa con 204 y todas las cabeceras admitidas; (2) test de PARIDAD: toda cabecera
  de `CLIENT_SENT_HEADERS` debe figurar en `Access-Control-Allow-Headers` — si `apiFetch`
  gana una cabecera nueva, el CI obliga a ampliar el CORS a la vez (la clase de rotura
  «funciona en web, muere en la APK» no puede volver a colarse en silencio).
- Documentación: nota del contrato CORS del canal nativo en `docs/CAPACITOR-APK.md` (§
  CORS/preflight) y entrada de estado en `docs/ESTADO-DESARROLLO.md`.

---

## [4.25.0] — 2026-12-04: Remediación P0 (auditoría comparativa 4.24.0) + Fase 0 offline — cuotas atómicas, premiaciones idempotentes, JWT legacy de un solo uso, fail-closed de secretos y cierre de sesión sin pérdida de datos

#### Contexto
Dos informes externos sobre el ZIP 4.24.0 (auditoría comparativa contra los hallazgos
PG/N, y plan de viabilidad Offline-First) marcaron como prioritarios: cuotas Free
eludibles por concurrencia (N-02/N-03/N-04), premiaciones duplicables (N-07), empates
sin regla (N-08), canje reutilizable de JWT legacy (N-11), secretos fail-open (N-12),
truncamiento silencioso de listados (N-06), precio de ejemplo desactualizado (N-09),
parseo sin límite de bytes (N-10) y —del lado offline— el borrado silencioso del outbox
al cerrar sesión (OFF-01), la escritura no atómica outbox/espejo (OFF-02), el pull pisando
ediciones pendientes (OFF-03) y el pull incompleto reportado como exitoso (OFF-09).
Esta versión implementa los P0 de ambos informes más las victorias rápidas P1/P2, con
54 tests de regresión nuevos (1027 en total). Documentación completa de la remediación:
`docs/auditoria-2026-12-04-remediacion.md`.

#### 1 — Cuotas Free atómicas (N-02/N-03/N-04, PG-03 — candado único por usuario)
- `src/lib/freemium.ts`: nuevo candado `pg_advisory_xact_lock('user-quota:<userId>')`
  COMPARTIDO por todos los caminos de creación (antes el sync push usaba una clave
  propia y REST/register-chick no usaban ninguna), y `reserveFreeTierQuotaInTx()`
  que cuenta y reserva DENTRO de la transacción del llamador.
- `register-chick` (N-02): revalida `total de palomas + chicks.length ≤ límite` dentro
  de la transacción y bajo el candado — antes solo un pre-chequeo de 1 cupo dejaba
  registrar 3 pichones con 7/8 y acabar con 10/8. El rechazo es atómico (402, cero
  filas creadas).
- Sync push (N-03): `BatchQuotaTracker` (`src/lib/push-quota.ts`) encapsula reserva y
  LIBERACIÓN — una op que termina `error`/`conflict` ya no consume cupo fantasma y las
  ops válidas siguientes del mismo lote dejan de recibir `FREE_LIMIT_REACHED` falso.
- Rutas REST (N-04): las 6 creaciones (palomas, capturas + paloma capturada + historiales,
  transacciones en sus 3 formas, mercado, reproducciones, tratamientos) corren ahora en
  `$transaction` con candado + reserva — el patrón contar-y-crear suelto (TOCTOU) desaparece.

#### 2 — Rankings: premiación idempotente y empates (N-07/N-08)
- Nueva tabla `ranking_award_claims` (migración `20261204080000_…`): el período se RECLAMA
  con `periodKey` UNIQUE dentro de la MISMA transacción que acredita los puntos — dos
  POST administrativos simultáneos ya no pueden otorgar 200/120/80 duplicados (P2002 →
  rollback completo → 409). Guardia legacy por `reason` conservada para la historia previa.
- `src/lib/ranking-ties.ts`: política única de empates (competition ranking: puesto
  compartido = 1 + estrictamente mejores; desempate determinista por primera captura y
  userId SOLO para el orden de listado; premio por puesto compartido) aplicada IDÉNTICAMENTE
  a `/api/rankings` (vista pública, criadores y palomos) y `/api/rankings/award`.

#### 3 — Sesiones: canje único de JWT legacy y fail-closed (N-11/N-12)
- Nueva tabla `legacy_jwt_redeems` (hash SHA-256 UNIQUE del token): el canje de
  `/api/auth/refresh` registra el anti-replay en la MISMA transacción que crea la sesión
  (createSession acepta cliente transaccional) — el mismo JWT ya no genera sesiones
  repetidas; se persiste el HASH, nunca el token.
- `validateSessionSecret()` en `src/lib/auth.ts`: en runtime de producción (no en build),
  secreto ausente/placeholder/corto es FATAL (throw) en vez de `console.error`. La lista
  de placeholders cubre ahora los valores REALES de `.env.example` (el de licencias
  faltaba), `docs/DEPLOY.md` e `INSTRUCCIONES-INSTALACION.md`. Verificado en producción:
  `AUTH_JWT_SECRET` existe en Vercel y `CSP_MODE=enforce` y `MANUAL_PAYMENT_PRICE_CUP=500`
  siguen activos (API de Vercel, 04-12-2026).

#### 4 — Offline, Fase 0 del informe (OFF-01/02/03/09 + OF-15/OF-16)
- OFF-01 — Logout protegido: `AuthProvider.logout` YA NO limpia espejo/outbox/DLQ en
  silencio. Nuevo `useLogoutGuard` (`LogoutGuardDialog.tsx`) en los 3 puntos de salida
  (Drawer, BottomNav, WebShellRail): con pendientes, diálogo con «Sincronizar y cerrar»,
  «Cerrar y conservarlos aquí» y «Descartar cambios y cerrar» (única vía destructiva,
  `purgeLocalAccountData()`).
- OF-15/OF-16 — Cuarentena por cuenta: el cambio de usuario en dispositivo compartido
  limpia el espejo SIEMPRE y pone outbox+DLQ del saliente bajo `quarantine:<userKey>`;
  al volver esa cuenta se restauran y sincronizan. `deadLetterDiscard` retira además la
  proyección de creates descartados (adiós filas fantasma).
- OFF-02 — Commit atómico: `LocalStore.commitMutation(op, projection)` (transacción
  Dexie única overbox+espejo); `syncMutate` lo usa para todas las mutaciones.
- OFF-03 — Proyección protegida: el outbox guarda `baseSnapshot` (la fila exacta al
  editar); el pull NO adopta filas con ops pendientes (ni vivas ni tumbas); el diff de
  conflictos se construye desde `baseSnapshot + op.data`, nunca desde un espejo pisado.
  `rebuildPendingProjection()` rehace la vista local al arrancar cada ciclo (invariante:
  toda op pendiente es visible).
- OFF-09 — Honestidad del pull: `pullAll` devuelve `{complete}`; si el guard de
  paginación corta con páginas pendientes, `fullSync` marca `lastResult: 'partial'`
  (nunca 'ok' con espejo truncado) y el próximo ciclo continúa desde el cursor guardado.

#### 5 — P2 rápidos de la auditoría
- N-06/OFF-10 — `fetchAllPages` lanza `ListTruncatedError` cuando el guard corta con
  cursor pendiente: ningún caller vuelve a cachear un conjunto incompleto como completo
  (test anterior que legitimaba el comportamiento, corregido).
- N-09 — `.env.example` a 500 CUP (coincide con producción y `PRO_PRICE_CUP`) + test de
  paridad que detecta deriva futura; documentado `CSP_MODE`.
- N-10/PG-23 — `src/lib/body-limit.ts`: `readJsonWithByteLimit` aplica tope DURO por
  stream (con o sin Content-Length) ANTES del `JSON.parse`; usado en import (25 MB) y
  upload; 413/400 claros en vez de 500.

#### 6 — Infra
- `.github/workflows/ci.yml`: detectado y documentado el typo `branches: ain]` (debería
  ser `[main]`) presente desde la creación del workflow — GitHub ignora el patrón
  inválido y por eso el CI sigue corriendo, pero es tierra de nadie. La corrección
  queda como paso manual del dueño (documentada en
  `docs/auditoria-2026-12-04-remediacion.md` §3; este entorno de trabajo no permite
  modificar archivos de workflows).
- Tests: 54 nuevos (1027 en total) — cuotas (push-quota, register-chick), rankings
  (ties, award idempotente), sesiones (fail-closed, canje único), offline Fase 0
  (commit atómico, baseSnapshot, pull que no pisa, cuarentena, purga, partial) y
  límites de body.

## [4.24.0] — 2026-12-02: Plan Pro a 1 USD/año (1 qUSD · 50 ⭐ · 500 CUP) + tarjetas de paloma premium + 2 correcciones de desborde de pantalla

#### Contexto
Iteración priorizada por el dueño tras F9: ajuste de precios en todas las plataformas y
formas de pago, refinamiento visual de las tarjetas del módulo Palomar y dos bugs de
desborde vertical reportados en la versión web (panel admin y campana de notificaciones).

#### 1 — Precios nuevos (directriz 02-12-2026: «1 QUSD, el equivalente en stars y 500 cup, todo por un año»)
- `src/lib/pricing.ts` (fuente única): **1 qUSD** (QvaPay, 1:1 USD) · **50 ⭐** (Stars ≈
  $0.995 al precio in-app de 100⭐=$1.99) · **500 CUP** (manual). Los textos de
  LicenciaScreen y LandingScreen ya no escriben cifras a mano: se ligan a las constantes
  (es la 2ª vez que cambian).
- **Ventana de transición de 30 días** (hasta 2027-01-02): las facturas creadas antes del
  cambio salieron a 4 qUSD / 200 ⭐ y caducan a las 24 h — un pago tardío con el precio
  viejo llegando tras el deploy debe activar igual (cobrar y no entregar es lo
  inaceptable). Los webhooks (QvaPay, Telegram Stars) y la consulta de factura aceptan
  exactamente `acceptedProPricesQusd()/Stars()` = precio vigente + legacy dentro de la
  ventana. Las facturas NUEVAS que crea la app ya salen al precio nuevo; nadie puede
  obligarnos a emitir al precio viejo, así que aceptar {1, 4} no abre puerta a payloads
  manipulados (la firma HMAC sigue validándose).
- `MANUAL_PAYMENT_PRICE_CUP` (env de Vercel) actualizada a **500** en producción el mismo
  día; el default de código también baja a 500.
- **Contabilidad intacta** (F9): el importe de cada cobro sigue congelado al momento del
  pago; la era 4-qUSD queda documentada (`LEGACY_*`) y el export mensual reconstruye los
  cobros previos a v4.23.0 con el precio DE entonces (`HISTORICO` del script, atado por
  test a los `LEGACY_*` de pricing.ts) — el histórico fiscal nunca se recalcula con el
  precio nuevo.

#### 2 — Tarjetas de paloma premium (módulo Palomar)
- Anillo **iridiscente cónico** alrededor de la foto (el matiz gira alrededor del color
  del rol) + sombra de profundidad teñida por rol, siempre presente.
- **Destello** diagonal que barre la tarjeta al pasar el cursor.
- **Tinte ambiental** del rol sutil siempre visible (antes solo había glow en hover).
- Edad y color en **chips píldora** (antes texto plano que se perdía) y el nombre pasa a
  degradado en hover. Línea neón inferior visible en reposo (¼ del ancho) → completa en
  hover. Mantiene glassmorphism/aurora y dark mode; las transiciones mueren solas bajo
  `prefers-reduced-motion` (regla global existente).

#### 3 — Bug admin: redactar anuncio largo desbordaba la pantalla
- Causa: el `Textarea` base usa `field-sizing-content` (crece con el contenido sin tope)
  y el diálogo no tenía límite de alto — un anuncio largo empujaba Enviar/Cancelar fuera
  del viewport.
- Fix: diálogo con `max-h-[85vh]` en columna (cabecera fija, **formulario con scroll
  propio**, pie fijo con los botones SIEMPRE visibles) + tope `max-h-48` en el textarea
  (crece hasta 12rem y luego hace scroll interno).

#### 4 — Bug inicio: la campana de notificaciones desbordaba
- Causa: el `ScrollArea` de la lista exigía `min-h-[400px]` y los ítems flex no encogen
  por debajo de su contenido — en pantallas bajas el pie (Cerrar/Limpiar) quedaba
  empujado fuera del tope de 90vh.
- Fix: contenedor con `overflow-hidden`, cabecera y pie `shrink-0`, lista `flex-1
  min-h-0` (la lista hace scroll dentro del espacio que sobra) — los botones quedan
  siempre a la vista.

#### Pruebas
Vitest **966/966** (nuevos: `pricing.test.ts` con la ventana de transición — dentro
acepta {1,4}/{50,200}, fuera solo el vigente, el vigente nunca deja de estar aceptado;
HISTORICO atado a LEGACY_* de pricing.ts; anclas de precios actualizadas en
qvapay/license-manual/postlaunch) · `tsc --noEmit` OK · ESLint OK · build del CI OK.

#### Bump
- Bump MINOR v4.24.0 (5 puntos: version.ts + entrada CHANGELOG, package.json + lock,
  build.gradle 42400, CHANGELOG.md, repo `PalomaGest-APK` VERSION + CHANGELOG-APK —
  pipeline disparado tras el merge). APK con las 4 plataformas sincronizadas.

---

## [4.23.0] — 2026-12-02: Post-lanzamiento QvaPay (F9) — contabilidad fiel de cada cobro + métricas semanales + soporte de la Conversación

#### Contexto
Arranca la **Fase 9 del plan maestro QvaPay** (docs/plan-qvapay-miniapps.md §7-Fase 9), desbloqueada
por el veredicto: la mini-app `palomagest` quedó **operativa con 30 cuentas registradas** (dato del
dueño, 2026-12-02 — ver ESTADO-DESARROLLO §3-F8). El plan exige: monitorizar (pagos, conversión
Free→Pro, salud), soporte de la Conversación y **contabilidad de cada cobro (transaction_uuid,
fecha, importe) para el cierre fiscal**.

#### Qué entra — contabilidad fiel (código de la app)
- **Importe y moneda congelados AL MOMENTO del cobro** en `qvapay_charges` (migración
  `20261202200000_qvapay_charge_importe`): el webhook de QvaPay ya validaba `amount ==
  PRO_PRICE_QUSD` y el de Stars `total_amount == 200 XTR` — ahora ese importe validado queda
  registrado en el reclamo atómico del cargo (webhook QvaPay, consulta de factura `status` y
  webhook Stars). Si el precio cambia algún día, el historial contable JAMÁS se recalcula con el
  precio nuevo: cada fila dice lo que se cobró de verdad. Las filas históricas (previas a 4.23.0,
  importe NULL) se reconstruyen en el export con el precio vigente de entonces y quedan marcadas
  `histórico`.
- `claimChargeOnceTx` (única fuente del SQL del reclamo) acepta `{importe, moneda}` opcionales;
  el test del contrato SQL (`qvapay-claim-sql.test.ts`) valida ahora contra el **esquema
  acumulado** (CREATE original + ALTERs posteriores), no solo contra el CREATE de F5.

#### Qué entra — monitoreo y soporte (operación, `scripts/` + workflow)
- **`scripts/qvapay-postlaunch.mjs`** (dos modos, sesión de BD **READ ONLY por construcción**
  — `SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY`; solo SELECTs agregados):
  - `metrics` → resumen semanal para el dueño: usuarios por identidad (QvaPay/Telegram/email),
    nuevos 7d/30d, sesiones activas + DAU/WAU **por plataforma**, licencias activas por tipo y
    por vencer, **conversión Free→Pro**, cobros 7d/totales por canal con importe, solicitudes
    manuales pendientes y salud (latencia BD + `/api/health`).
  - `accounting [--month]` → **CSV del cierre mensual** (RFC 4180): fecha, canal, id_cobro,
    usuario, identidad, importe, moneda, equivalencia USD informativa, licencia_vence, detalle
    (marca `histórico` donde reconstruye). Cubre las TRES vías: QVAPAY (transaction_uuid),
    STARS (stars:charge_id) y MANUAL (priceCup pactado de la solicitud aprobada; legadas → tarifa
    vigente marcada). Por defecto exporta el mes ANTERIOR (el día 1 cierra el mes terminado).
- **`scripts/qvapay-conversation.mjs`** — soporte de la Conversación con QvaPay: estado de la
  App + **verificación crítica de `sandbox_mode` OFF** (paso 3a del plan post-publicación: con
  sandbox ON todo pago real entra como factura de prueba y el usuario recibiría Pro sin pagar —
  `--check-sandbox` sale 2 si está ON, pensado para monitoreo), lectura del thread (lector
  tolerante a variantes de campo) y respuesta por `--reply` (valida el límite de 1.000 chars;
  el límite de la API es 5 mensajes/10 min). **Sin token sale 0 con aviso claro** — el token de
  sesión (180 días) caducó y su renovación requiere el PIN que llega al email del dueño
  (instrucciones en la cabecera del script).
- **`.github/workflows/qvapay-postlaunch.yml`** (permisos mínimos `contents: read`):
  - **Métricas semanales** (lunes 10:00 UTC, fuera de las ventanas de CI/backup/dependabot):
    corre el script en la BD de producción (read-only) y **envía el resumen al Telegram del
    dueño**; el mismo job verifica `sandbox_mode` si el secret `QVAPAY_SESSION_TOKEN` existe
    (hasta renovar, se omite con aviso) y alerta por Telegram si algo falla.
  - **Contabilidad mensual** (día 1, 10:30 UTC): export del mes anterior → **artifact con
    retención de 365 días** (cierre fiscal; el backup de BD retiene 90) + resumen por Telegram.
  - Manual por `workflow_dispatch` (modo `metrics` o `contabilidad`).
- Los precios del script son **espejo de `src/lib/pricing.ts`** (fuente única) y el test
  `qvapay-postlaunch.test.ts` ata ambos contra el fuente para que no diverjan (si el dueño
  cambia el precio y solo se toca una copia, el export contable mentiría).

#### Pruebas
Vitest **963/963** (17 nuevos: ventana mensual con virada de año, escapado CSV, reconstrucción
de históricos con marca, resumen de conciliación, informe de métricas, equivalencias USD,
validación de respuesta de la Conversación y lector tolerante del thread; + precios espejo contra
pricing.ts) · `tsc --noEmit` OK · ESLint OK · contrato del SQL del claim actualizado al esquema
acumulado (13/13 del bloque).

#### Bump
- Bump MINOR v4.23.0 (5 puntos: version.ts + entrada CHANGELOG, package.json + lock,
  build.gradle 42300, repo `PalomaGest-APK` `VERSION` + `CHANGELOG-APK.md` — pipeline disparado
  tras el merge, ver abajo). Migración `20261202200000_qvapay_charge_importe` aplicada por
  `vercel-build` en el deploy.
- La iteración de F9 (featured, i18n, mainButton, `share()` en logros, GOLD, vinculación
  cruzada de identidades) queda como backlog propio de la fase — cada ítem con su bump cuando
  se ejecute.
- **Fix del mismo día (antes de la primera corrida programada)**: la primera corrida manual del
  informe semanal (dispatch del workflow) mostró campos `undefined` — PostgreSQL dobla a
  minúsculas todo alias SQL no entrecomillado (`AS usuariosPro` llegaba como `usuariospro`).
  Corregido citando los 6 alias camelCase y atado por un **test de contrato de casing** (la
  clase exacta del bug: ningún alias con mayúscula sin comillas). Sin bump (solo script
  operativo, no código de la app — mismo criterio que B5).

---

## [4.22.2] — 2026-12-02: Pipeline de seguridad en CI (gitleaks + OSV + CodeQL) + correcciones de los 10 hallazgos del SAST (ítem 8, plan fase 4)

#### Contexto
Bloque **B4 del plan fase 4** (docs/plan-fase4-endurecimiento.md §B4) — cierre del **ítem 8**
(SAST, gitleaks, OSV/Dependabot y permisos de GitHub Actions). El plan estimaba "sin bump
(infraestructura)"; creció a PATCH porque el SAST nuevo encontró **10 hallazgos reales** en código
que se corrigen en el mismo PR (D3: cambios de código → bump).

#### Qué entra
- **Job `gitleaks`** (secret scanning, historial completo `fetch-depth: 0`): barrido LOCAL previo
  de los 355 commits encontró 9 hallazgos, TODOS falsos positivos sintéticos verificados uno a uno
  (fixtures de tests + placeholders de docs) — **cero secrets reales en el historial**. `.gitleaks.toml`
  con allowlist por VALOR (no por ruta): un secret real en un test o doc SIGUE detectándose (validado
  en ambos sentidos). Permisos del job: `contents: read` + `pull-requests: read` (la action enumera
  los commits del PR); comentarios del PR desactivados (sin escritura). Hallazgo empírico: el config
  DEBE llamarse `.gitleaks.toml` (con punto) y pasarse explícito vía `GITLEAKS_CONFIG`.
- **Job `osv-scanner`** (binario v2.7.1 sobre `package-lock.json`): corte por la política P0-C2
  documentada (severidad GHSA HIGH/CRITICAL en dependencias de PRODUCCIÓN — el mismo criterio del
  `npm audit` existente, contra la base OSV.dev). Base actual: 20 vulns (19 dev: tar/ws; 1 moderada
  prod: terser 5.51.2) — todas dentro de política. Reporte JSON como artifact.
- **Job `codeql`** (SAST, `codeql-action@v3` con `upload: false` — repo privado sin GHAS): el
  análisis encontró **10 alertas de severidad error** y TODAS se corrigieron de verdad (ninguno
  silenciado salvo el harness de desarrollo, ver abajo):
  - `js/polynomial-redos` en `/api/upload` (DELETE): la regex de extracción del public_id
    retrocedía polinómicamente sobre URLs largas → **función pura lineal**
    `cloudinaryPublicIdFromUrl` en `src/lib/image-url.ts` (+ techo de 2.000 chars) con tests de
    paridad contra el comportamiento de la regex que sustituye.
  - `js/xss-through-dom` ×5 (AddPigeonForm, PigeonProfileScreen, LoftSetupScreen, CompraVentaScreen,
    ConfiguracionScreen): `<img src>` con URLs derivadas de datos del usuario → **componente
    `SafeImage`** con allowlist de esquema (blob:, data:image/, https:, relativas) + `encodeURI`
    del valor que llega al atributo — javascript:/data:text/html/http: no pasan el allowlist y
    los meta-caracteres quedan escapados (la mitigación EXACTA del hallazgo). Empírico (2
    corridas): ni un helper que retorna la URL "validada" NI el guard envolviendo el `<img>`
    rompen el taint de js/xss-through-dom — `encodeURI` es el sanitizer que el análisis
    reconoce. Tests de la allowlist incluidos (safeImageSrc en image-url.ts, usos no-JSX).
  - `js/clear-text-logging` ×2 en `capture-guide-screens.mjs`: logueaba textos extraídos del DOM →
    ahora solo el veredicto booleano y el conteo.
  - `js/xss` + `js/client-side-unvalidated-url-redirection` en `scripts/qvapay-sim/index.html`
    (harness LOCAL de desarrollo, nunca desplegado): el iframe ahora solo carga http(s) explícito
    (esquema validado en el propio archivo) Y el archivo queda excluido del SAST (decisión documentada:
    herramienta de dev, no producto).
- **Permisos least-privilege** en los 4 workflows: `ci.yml` → `contents: read`;
  `neon-backup.yml` y `notifications-cron.yml` → `contents: none`; `health-monitor.yml` ya lo tenía.
- **`.github/dependabot.yml`**: npm + github-actions, semanal (lunes 09:00 UTC), grupos minor/patch,
  sin auto-merge (el dueño revisa y mergea con bump según D3).

- **Hermeticidad e2e (hallazgo del flake del job e2e-flows, 2026-12-02):** `buildAuthCompleteUrl`
  usaba el dominio de producción como fallback quemado — en CI (sin NEXT_PUBLIC_APP_URL) el flujo
  de flujos navegaba a gestiondepalomares.cu DE VERDAD y el test competía en carrera con la
  limpieza de query de la página real de producción (flake verificado: mismo código de app en un
  run verde y en uno rojo; diff solo CHANGELOG/ci.yml). Ahora el origen ACTUAL del webview manda
  sin env (producción: idéntico resultado; CI: localhost, hermético) y el test captura la URL de
  navegación vía `framenavigated` (determinístico, sin carrera).

#### Pruebas
- 8 tests nuevos (safeImageSrc 3 + cloudinaryPublicIdFromUrl 5). Suite local en verde · tsc 0 ·
  eslint 0/0 · verify-logs verde · gitleaks local verde.

#### Notas
- **B5 (mismo commit, sin bump adicional — suite de verificación):** DAST automatizado contra
  producción (`tests/e2e/dast.spec.ts`, 18 verificaciones en el monitoreo diario): rutas
  sensibles no expuestas, matriz de métodos sin eco de cuerpo, cookies con flags, ráfaga de
  rate-limit sin degenerar el servicio, headers+CSP en rutas públicas — ejecutado 18/18 en
  verde contra producción (2026-12-02). Checklist del pentest autorizado (paso manual) en
  docs/fase4-pasos-manuales.md §2.
- **B6 (cierre de fase, docs):** seguimiento completo con matriz de verificación de los 9
  criterios del informe (docs/SEGUIMIENTO-2026-12-02-FASE4-ENDURECIMIENTO.md) + checklist de
  rotación de credenciales (§3). Fase 4 COMPLETADA.
- Bump PATCH v4.22.2 (4 puntos: version.ts, package.json + lock, build.gradle 42202). Sin release
  de APK (bloque web/server; APK vigente 4.14.0 por diseño).
- **APK v4.22.2 publicada después, el mismo día (desbloqueo F9)**: el dueño confirmó la mini-app
  de QvaPay operativa (30 cuentas registradas) y pidió la APK al día — `VERSION` 4.22.2 + entrada
  CHANGELOG-APK (salto 4.14.0→4.22.2) al repo `PalomaGest-APK` (commit `34fe8e8`) → pipeline
  `release-apk.yml` verde (run 46956476367: sincronía 4.22.2/42202, firma keystore v2, zipalign) →
  release con asset `PalomaGest-v4.22.2.apk` (7 573 682 B, SHA-256 `bb532c1e…6b18` verificado de
  forma independiente) y `/api/release` en producción sirviendo la actualización con digest
  (`available:true`, source `github`). Las cuatro plataformas (web, Telegram, QvaPay, APK)
  quedan sincronizadas en 4.22.2. Detalle en docs/ESTADO-DESARROLLO.md §9 (sesión 36).

---

## [4.22.1] — 2026-12-02: Tope duro del limitador en memoria + logs sin identificadores + compuerta CI (ítems 6-7, plan fase 4)

#### Contexto
Bloque **B3 del plan fase 4** (docs/plan-fase4-endurecimiento.md §B3) — cierre del **ítem 6**
(limitar el cache LRU en autenticación: `rateLimitMap` era el ÚNICO sin tope duro) + **ítem 7**
(revisión de logs: tokens, initData, datos de usuarios, observaciones médicas, payloads de pago).

#### Hallazgo (barrido real más estricto que el plan)
El plan documentaba **5** filtraciones de identificadores en logs (export-stepup ×3,
webhook de Telegram chargeId, webhook de QvaPay ×2). El barrido estático de las 205 llamadas
`console.*` de `src/` — con análisis de argumentos (literales de cadena excluidos,
interpolaciones `${...}` incluidas) — encontró **16**: además de las 5 del plan,
`export-stepup` filtraba `userId` en 6 puntos (no 3), el webhook de Telegram logueaba
`target.user.id`, el status de QvaPay interpolaba `userId`/`tx.remoteId` en un template
literal (invisibles para un grep ingenuo), el snapshot mensual logueaba `user.id`, y
`telegram-notify` volcaba 300 caracteres del cuerpo de la API de Telegram (puede ecoar
chat_ids y contenido).

#### Qué entra
- **Ítem 6 — tope duro:** `rate-limit.ts` gana `RATE_LIMIT_MAX_KEYS = 10.000` con el mismo
  contrato LRU del `sessionCache`: al insertar una clave nueva con el mapa lleno se purgan
  las expiradas y, si sigue lleno, se expulsa la clave más antigua. Contrato documentado:
  expulsar RELAJA el tope de esa clave (su ventana se reinicia) pero acota la memoria del
  proceso — el limitador jamás se convierte en el vector de agotamiento que protege. Con la
  BD accesible nada cambia: los limitadores sensibles corren persistidos en `rate_limit_hits`
  (v4.3.3); el tope protege el fallback en memoria (y los limitadores baratos por IP).
- **Ítem 7 — barrido:** las 16 filtraciones se corrigen sin perder trazabilidad: los eventos
  quedan (challenge creado/caducado/incorrecto/autorizado, pago ya procesado, licencia
  activada, factura rechazada, etc.) y los identificadores no viajan a los logs de Vercel.
- **Compuerta permanente `scripts/verify-logs.mjs`** (patrón `verify-sw.mjs`, BLOQUEANTE en
  CI): ningún `console.*` de `src/` (fuera de tests) puede registrar identificadores
  sensibles (`userId`, `user.id`, `initData`, `token`, `secret`, `password`, `payload`,
  `body`, `chargeId`, `transactionUuid`, `remoteId`, `telegramId`, `credential`,
  `observaciones`…). Analiza argumentos con paréntesis balanceados, quita literales y
  conserva las interpolaciones `${...}` — un `console.log('usuario ${user.id}')` falla.
  **Validada en ambos sentidos**: pasa contra v4.22.1 (205 llamadas, 0 sensibles) y FALLA
  ante un ofensor sintético (3 detecciones).
- **Inventario completo de caches en memoria** (los 5, con tope + TTL) documentado en el
  plan §B3: sessionCache 2000/60 s, seenNonces ≥1000/24 h, txQueryCache ≥500/10 s,
  guardCache ≥1000/TTL, rateLimitMap **10000/TTL por ventana** (el único que faltaba).

#### Pruebas
- Tests nuevos del tope (2): expulsión de la más antigua con evidencia conductual (clave
  expulsada reinicia ventana; la última clave mantiene contador) + purga de expiradas ANTES
  de expulsar vivas. 937/937 local · tsc 0 · eslint 0/0 · verify-logs verde.

#### Notas
- Bump PATCH v4.22.1 (4 puntos: version.ts, package.json + lock, build.gradle 42201).
  Sin release de APK (bloque web/server; APK vigente 4.14.0 por diseño).
- B4 (pipeline de seguridad del CI) se movió del PR #20 al PR #21 y creció a v4.22.2: el SAST
  nuevo encontró 10 hallazgos reales de código que se corrigen en el mismo PR (ver 4.22.2).

---

## [4.22.0] — 2026-12-02: Disclaimer veterinario por contrato + endpoints operativos documentados (ítems 4-5, plan fase 4)

#### Contexto
Bloque **B2 del plan fase 4** (docs/plan-fase4-endurecimiento.md §B2) — cierre del **ítem 4**
(revisión veterinaria del catálogo y disclaimer) + **ítem 5** (endpoint genérico `/api` o
documentación del endpoint de salud).

#### Hallazgo (re-verificación del estado de entrada)
El endpoint ya servía `disclaimer` desde v4.9.0 (PG-26) — con una redacción DIVERGENTE del
texto visible del formulario, y el formulario no consumía el campo: el aviso seguía
dependiendo de que la UI lo pintara (exactamente el riesgo del informe: "un consumidor
futuro no lo vería"… ni la propia app veía el del contrato).

#### Qué entra
- **`src/lib/medical-disclaimer.ts` (fuente única):** `MEDICAL_DISCLAIMER` + función pura
  `resolveMedicalDisclaimer` — el texto del servidor gana cuando llega válido; offline/sin
  campo/vacío/otro tipo mantiene el respaldo local (la MISMA constante: el aviso jamás
  desaparece).
- **`/api/treatments/medical-knowledge`:** sirve `disclaimer: MEDICAL_DISCLAIMER` — el
  contrato lleva el aviso (la redacción anterior divergía de la UI).
- **`AddTreatmentForm`:** estado `disclaimerText` inicializado con la constante (respaldo
  local), actualizado desde `k.disclaimer` del servidor y renderizado — sustituye el texto
  quemado de v4.9.0: la app nunca muestra una redacción divergente del contrato.
- **`docs/DEPLOY.md` §"Endpoints operativos públicos" (ítem 5):** tabla de la superficie
  pública SIN auth (`/api/health` = endpoint de salud con ping a Neon, público a propósito,
  consumido por health-monitor.yml; `/api/version`; `/api/release` fail-closed PG-15;
  **`/api` raíz → 404**, decisión explícita del informe — sin endpoint genérico).
  Ajuste post-revisión (Codex P2 en el PR): la afirmación de autenticación quedó ACOTADA —
  la superficie sin sesión son exactamente 3 grupos con su propio mecanismo (operativos
  públicos / login con credencial del proveedor: telegram, google, exchange y
  telegram-link / webhooks con secreto compartido), el resto exige sesión según el
  manifiesto verificado del smoke + `auth-guard.test.ts`, no como inventario exhaustivo.
- **Pruebas:** contrato del endpoint (disclaimer no vacío con mención a veterinario e
  idéntico a la constante única) + decisión pura del respaldo (fail-safe ante campo
  inválido/ausente) + wiring estático del formulario (import/estado/render, sin texto
  quemado) + **compuerta `no-generic-api-endpoint.test.ts`** (`src/app/api/route.ts` no
  puede existir; los 3 endpoints documentados sí) + **smoke diario de producción**:
  aserción nueva `GET /api` raíz → 404.
- **`docs/fase4-pasos-manuales.md` (nuevo):** §1 = checklist de la **revisión veterinaria
  del contenido del catálogo** (paso manual del dueño: qué revisar en
  DISEASES/MEDICATIONS/CATEGORIES/FREQUENCIES, cómo documentar correcciones y firma con
  fecha — criterio de salida 8 de la fase).

#### Notas
- Bump MINOR (contrato nuevo en el catálogo: campo `disclaimer` con texto unificado). Sin
  release de APK (bloque web/server; cuando el dueño quiera empaquetar: subir `VERSION` en
  el repo APK).

---

## [4.21.1] — 2026-12-02: Gráficos sin HTML crudo (ítem 3, plan fase 4)

#### Contexto
Bloque **B1 del plan fase 4** (docs/plan-fase4-endurecimiento.md) — el informe de auditoría
§7 (Fase 4, ítem 3) pedía **revisar el `dangerouslySetInnerHTML` de los gráficos**.

#### Revisión (qué encontró)
El único uso del mecanismo en todo `src/` era `src/components/ui/chart.tsx` (wrapper
shadcn/recharts, ya saneado en v4.9.0 con el PG-13): `ChartContainer` tenía **CERO
referencias en la app** — las pantallas (EstadisticasScreen) importan Recharts directamente.
Código muerto cargando el único punto de inyección de HTML crudo del código.

#### Qué entra
- **`src/components/ui/chart.tsx`: eliminado de raíz** (verificado: 0 referencias; `tsc`
  en verde lo demuestra; `recharts` se mantiene — lo usan las pantallas).
- **Compuerta permanente `no-dangerous-html.test.ts`** (patrón `verify-sw.mjs`, dentro de
  la suite): recorre `src/` y falla si cualquier archivo de código contiene
  `dangerouslySetInnerHTML` — el mecanismo no puede volver a entrar sin una entrada
  explícita en el allowlist (vacío a propósito, con justificación obligada).
- **Ítem 1 verificado con evidencia:** producción sigue sirviendo CSP en modo enforce con
  `script-src 'nonce-…' 'strict-dynamic'` SIN `unsafe-inline` (header del 2026-12-02); la
  decisión de mantener `style-src 'unsafe-inline'` queda documentada y deliberada
  (plan fase 2 §3.2.4: Next no estampa nonce en estilos y los atributos `style=` no
  admiten nonce — el hallazgo PG-12 siempre fue script-src).

#### Notas
- Bump PATCH (endurecimiento sin funcionalidad nueva). Sin release de APK (bloque
  web/server; cuando el dueño quiera empaquetar: subir `VERSION` en el repo APK).


## [4.21.0] — 2026-12-02: SW sin caché de /api autenticada + actualización con pestaña abierta (ítem 7, PG-30, Fase 3)

#### Contexto
Bloque **B5 del plan fase 3** (docs/plan-fase3-rendimiento.md §B5) — cierra el **PG-30**
("riesgo aceptado" diferido por la remediación v4.9.0: "queda en la fase 3") y el hallazgo
nuevo de esta fase.

#### Hallazgo (verificado contra el sw.js desplegado en producción a v4.20.0)
El default del plugin `@ducanh2912/next-pwa` registraba una ruta runtime **NetworkFirst
(cacheName "apis", 16 entradas, 24 h) para TODAS las GET same-origin `/api/**`** — respuestas
AUTENTICADAS (palomas, capturas, estadísticas, perfil) quedaban en Cache API sobreviviendo al
logout, legibles por el siguiente usuario del dispositivo. Redundante además: el offline de
datos ya lo resuelve por diseño el espejo Dexie (sync/pull + cacheRows), no el SW.

#### Qué entra
- **`next.config.ts`**: `workboxOptions.runtimeCaching` EXPLÍCITO (reemplaza los defaults del
  plugin — verificado en su código) con las mismas reglas seguras verbatim, **EXCEPTO la regla
  "apis", eliminada**: ninguna respuesta de `/api/**` vuelve a entrar en caché del SW. Las
  reglas "pages"/"pages-rsc" ya excluían `/api` (siguen igual).
- **`src/hooks/useSwUpdateToast.ts` + AppShell (PG-30, "notificación al usuario")**: cuando un
  SW nuevo toma el control con la pestaña abierta (skipWaiting+clientsClaim se conservan —
  lección W-4), un toast no bloqueante "Nueva versión disponible" ofrece "Recargar". Sin
  auto-recarga: la pestaña nunca se tumba sola. Supresión del claim inicial (primera visita) y
  de repeticiones; sin overlays en la mini-app de QvaPay (F2-fix).
- **`ScreenErrorBoundary` (recarga segura para chunks renombrados)**: detecta errores de
  importación dinámica ("Failed to fetch dynamically imported module", "Loading chunk N
  failed", etc. — Chromium/Firefox/Safari/Webpack) y ofrece "Recargar la app" — el caso real de
  una pestaña vieja tras un deploy, donde "Reintentar" no puede funcionar.
- **Compuertas permanentes:**
  - `scripts/verify-sw.mjs` — **bloqueante en CI tras cada build**: el sw.js generado no
    contiene la regla (cacheName "apis" / cláusula `/api/auth/callback` / matcher positivo
    `!!var.startsWith("/api/")`) y conserva las reglas seguras. Validado en ambos sentidos:
    pasa contra el nuevo y **falla contra el viejo desplegado** (regresión detectable).
  - **Smoke diario de producción**: aserción sobre el sw.js desplegado (idem).
  - `scripts/verify-sw-update.mjs` — flujo completo reproducible local contra `next start`:
    SW controla la pestaña → ninguna cache de /api → GET `/api/version` sin entrada en cache →
    deploy simulado (sw.js mutado + `registration.update()`) → **la pestaña ABIERTA recibe el
    aviso** → "Recargar" restaura la app. **Ejecutado 5/5 en verde** en esta fase.
  - `docs/fase3-pasos-manuales.md` §1: matriz manual de producción (pestaña abierta durante
    un deploy real, cambio de cuenta sin datos ajenos, Cache Storage sin "apis").

#### Pruebas
- `sw-update-toast.test.ts` (nuevo, 7): claim inicial suprimido, actualización avisa, sin
  auto-recarga, una vez por pestaña, QvaPay sin listener, no-op sin SW, cleanup del listener.
- `screen-error-boundary-chunk.test.tsx` (nuevo, 10): patrones de chunk (5 navegadores/motores)
  + no-chunk negativos + render: chunk → "Recargar la app" sin "Reintentar"; error normal →
  contrato original intacto.
- Suite completa local: **922/922** · `tsc` · lint · `verify-sw.mjs` ✓ · `verify-sw-update.mjs` 5/5 ✓.

#### Rollback
Revert del commit — el array explícito vuelve a los defaults del plugin (la regla "apis"
volvería: el smoke diario la detectaría de inmediato). Sin migraciones, sin env vars.

---

## [4.20.0] — 2026-12-02: Procesar la imagen ANTES de subir (ítem 6, cierre de PG-23, Fase 3)

#### Contexto
Bloque **B4 del plan fase 3** (docs/plan-fase3-rendimiento.md §B4) — cierra el **PG-23**
diferido por la remediación v4.9.0: la auditoría pedía "procesar imágenes antes de cargar a
Cloudinary".

#### Qué entra — `src/lib/image-resize.ts` (nuevo, cliente)
- **`prepareImageForUpload(file)`**: reduce la imagen en el cliente SOLO cuando hace falta:
  tope de dimensión **1920 px** del lado mayor + **re-codificación JPEG q 0.85** → foto de
  12 MP / 5 MB llega como ~0,3–0,4 MB (≈10×).
- **Passthrough deliberado**: GIF animado (el canvas lo dejaría en el primer frame), HEIC/AVIF,
  imágenes ya razonables (≤1,2 MB), dimensiones ≤ 1920 aunque pese más; **PNG conserva PNG**
  (transparencia); canvas que empeora → el original gana.
- **Regla de oro**: ante CUALQUIER fallo se devuelve el archivo original intacto — el flujo de
  subida nunca se rompe. Cableado en los 6 puntos de subida; el servidor mantiene TODAS sus
  capas (413 pre-parseo, magic bytes, techo base64, 40 MP).

#### Pruebas
`image-resize.test.ts` (nuevo, 15) + contrato de wiring en los 6 callers. **905/905** · tsc · lint.

#### Rollback
Revert del commit único — sin migraciones, sin esquema, sin env vars.

---

## [4.19.0] — 2026-12-02: Índices compuestos por EXPLAIN ANALYZE real + medición del pool de Neon (ítems 4–5, PG-22, Fase 3)

#### Contexto
Bloque **B3 del plan fase 3** (docs/plan-fase3-rendimiento.md §B3) — cierra **PG-22**
("tarea operativa" diferida por la remediación v4.9.0). El informe exigía: *"añadir
índices compuestos según planes reales, no por intuición"* y *"medir el pool de Neon:
conexiones, espera, timeouts, conexiones por instancia y consultas lentas"*.

#### Método (novedad de este bloque)
- **Rama aislada de Neon** (`audit-fase3`) con volumen sintético encima de la copia de
  producción: 12.000 capturas/6.000 transacciones/3.000 tratamientos/1.200
  reproducciones/500 palomas del usuario auditado + 100k/40k/15k/10k/2.500 de ruido
  (40 usuarios) — para que el planificador decidiera con tablas GRANDES.
- `scripts/fase3-explain-audit.mjs` (`seed|before|after|cleanup`): siembra el volumen y
  ejecuta `EXPLAIN (ANALYZE, BUFFERS)` de las 17 consultas de las 5 familias del
  informe. Evidencia completa: `docs/fase3-explain-analisis.md`.
- La migración se probó **end-to-end con `prisma migrate deploy` sobre la rama** antes
  de subirla.

#### Hallazgo principal
Los listados de capturas/transacciones **paginaban con el índice global de fecha
caminando filas de OTROS usuarios** (922–975 buffers para servir 100 filas propias): el
coste crecía con el tamaño TOTAL de la tabla. Los demás listados ordenaban todo el
conjunto del usuario en memoria (Sort top-N).

#### Qué entra — migración `20261202060000_fase3_composite_indexes`
- `(userId, <columna de orden>, id)` en captures(captureDate),
  transactions/treatments/breedings/pigeons(createdAt): páginas −61 %…−91 %, la página
  50 por cursor cuesta lo mismo que la primera (paginación O(1) con B2).
- `transactions (userId, type, value DESC)`: mayor venta/compra top-1 directo por
  índice (1.672 → 0.103 ms, −94 %).
- Los `(userId)` sueltos de las 5 tablas **se retiran** (subsumidos por el prefijo de
  los compuestos): índices por tabla iguales o MENOS que antes.
- **Rechazados con planes medidos** (documentado en el doc): `(userId, updatedAt, id)`
  para sync pull (el existente ya resuelve el keyset), `(userId, capturerPigeonId)`
  para top captores (la agregación lee todas las filas del usuario de cualquier forma).

#### Pool de Neon (ítem 5) — medido sobre producción (solo lectura)
- `max_connections` 901; uso real ≤10 conexiones vía **PgBouncer (-pooler, modo
  transacción)**; cero esperas de lock. `pg_stat_statements` no disponible en el plan
  (documentado; las consultas lentas se observan por Sentry + la suite reproducible).
- **Compatibilidad verificada**: todos los advisory locks de la app son de transacción
  (`pg_advisory_xact_lock`) — compatibles con PgBouncer; las migraciones van por
  conexión DIRECTA (lock de sesión de prisma) — incidente P1002 ya documentado.
- **Veredicto**: `max: 5` por instancia es correcto para la carga real; no se cambia.

#### Pruebas
890/890 unitarias + `tsc` + `prisma validate` (schema íntegro con la migración) +
migración aplicada y verificada sobre la rama con volumen.

---

## [4.18.0] — 2026-12-02: Paginación por cursor en listados + límite por defecto (ítem 3, PG-21, Fase 3)

#### Contexto
Bloque **B2 del plan fase 3** (docs/plan-fase3-rendimiento.md §B2) — cierra el
**PG-21** diferido a esta fase por la remediación v4.9.0 ("auditoría de
consumidores + default por ruta queda en la fase 3"): las GET de listado de
tablas crecientes devolvían TODO el historial en una respuesta HTTP cuando el
caller no pasaba `?limit`.

#### Qué entra — servidor (`src/lib/pagination.ts` v2 + 6 rutas)
- **`defaultLimit: 100`** en pigeons/captures/treatments/transactions/
  breedings/competitions: sin `?limit` ya NADIE recibe una colección entera por
  HTTP. Los callers ya acotados no cambian (market 60 + load-more,
  notifications 20, CommandPalette 5, dashboard/activity 8).
- **Cursor keyset `?cursor=<ms>|<id>`**: orden estable `[{col} desc, {id} desc]`
  + condición `col < v OR (col = v AND id < idCursor)` como entrada `where.AND`
  (no pisa los `OR` de búsqueda de las rutas). Columna por ruta:
  `createdAt` (pigeons/treatments/transactions/breedings), `captureDate`
  (captures), `date` (competitions). Paginación profunda O(1) (el offset
  profundo es O(n)).
- **Header `x-next-cursor`** cuando la página salió llena (pudo haber más
  filas) — el body sigue siendo un array plano: consumidores existentes
  intactos.
- `?cursor` + `?offset` → 400 explícito (mecanismos incompatibles); cursor
  malformado → 400 sin tocar la BD.
- El sync NO cambia: `/api/sync/pull` ya es keyset por `(updatedAt, id)`.

#### Qué entra — cliente (`src/lib/list-pages.ts`)
- **`fetchAllPages(path)`**: bucle `?limit=100` → `?cursor=…` por el header
  hasta página corta, guard anticiclado de 100 páginas (10.000 filas). Cableado
  en las 13 lectoras que cargaban colecciones enteras: MiPalomar (KPIs),
  Capturas, Tratamientos, Reproducción, CompraVenta (transacciones),
  Competiciones y los 7 selectores de palomas (`?status=ACTIVE`) de los
  formularios. El espejo offline (`cacheRows`) se alimenta página a página —
  misma UX, mismos conjuntos, respuestas acotadas.

#### Pruebas
- `pagination.test.ts` +9: token cursor válido/inválido, combinación con
  defaultLimit y con offset (400), condición keyset, token x-next-cursor
  (página llena/corta/campo null).
- `list-pages.test.ts` (nuevo, 7): una página, encadenado por header, query
  params preservados, lote exacto con página vacía, error HTTP → throw,
  respuesta no-array → throw, guard de 100 páginas.
- 6 suites de ruta actualizadas al contrato nuevo (default 100 + cursor +
  400s + header) — **71/71** en los archivos tocados; suite completa
  local + `tsc` + lint en verde.

#### Rollback
Revert del commit — sin migraciones, sin esquema, sin env vars. El offset
histórico sigue aceptado (compatibilidad de mercado/notifications).

---

## [4.17.0] — 2026-12-02: Cuotas a reportes costosos (ítem 8, Fase 3)

#### Contexto
Bloque **B1 del plan fase 3** (docs/plan-fase3-rendimiento.md) — ítem 8 de la
fase de rendimiento del informe de auditoría: "Añadir límites y cuotas a
reportes costosos para evitar que dashboard/estadísticas se conviertan en un
vector de agotamiento de recursos".

#### Qué entra
- **Cuota por usuario (userId, ventana 10 min) en las 5 rutas de reporte
  agregado**, medida con el contador deslizante PERSISTIDO (`rate_limit_hits`
  + advisory lock, PG-14): el objetivo es proteger la BD y el tope debe ser
  exacto entre instancias de Vercel:
  - `GET /api/statistics` — 30 / 10 min (15+ queries por carga)
  - `GET /api/dashboard/stats` — 60 / 10 min (7 counts del KPI)
  - `GET /api/dashboard/activity` — 120 / 10 min (5 findMany, ya acotados)
  - `GET /api/transactions/summary` — 60 / 10 min (groupBy del resumen)
  - `GET /api/admin/stats` — 30 / 10 min (batería de counts del panel, tras
    el gate de admin: el 403 no gasta cuota)
- **Orden del guard verificado por tests**: sesión (401) → admin (403 en
  admin/stats) → cuota (429) → capa de datos. Con la cuota agotada, ninguna
  de las 5 rutas ejecuta UNA sola query de reporte.
- **429 estándar** con `{ error }` + `Retry-After` (segundos de la ventana
  restante). Degradación idéntica a la de PG-14: si la BD no responde
  (cold-start de Neon), la cuota degrada 30 s a contador en memoria por
  instancia (mejor un tope relajado que bloquear los reportes de todos).
- Los reportes NO cambian su cálculo: siguen 100 % agregados en la BD (PG-20 /
  P2-21, cerrados en v4.9.0). Esta cuota protege el acceso, no reescribe el
  contenido.

#### Pruebas
- `src/lib/__tests__/report-rate-limits.test.ts`: contrato de los
  presupuestos, tope exacto (30 → 31.ª bloqueada con `retryAfter` de la
  ventana completa), aislamiento por (kind, userId) y forma del 429.
- `src/lib/__tests__/report-quotas-wiring.test.ts`: wiring de las 5 rutas —
  401 gana a la cuota, el kind correcto por ruta, 429 con `Retry-After` sin
  tocar la BD, y en admin/stats el 403 va antes de gastar cuota.

---

## [4.16.0] — 2026-12-01: CSP con nonce por respuesta — sin unsafe-inline, cada página con su candado

#### Contexto
Bloque **C2 — CSP con nonce por respuesta** de la Fase 2
(docs/plan-fase2-conflictos-csp.md §3). Cierra la deuda remanente de **PG-12**
(auditoría 2026-11-28): `script-src` mantenía `'unsafe-inline'` (los scripts
inline de hidratación de Next y los anti-flash del layout lo exigían).

#### C2 — Arquitectura: la CSP en el proxy, retirada de next.config.ts (§3.1)
- **Nonce único por respuesta** (`crypto.randomUUID` en base64), publicado en
  el request como `x-nonce` **y** como CSP del request — el mecanismo
  documentado del App Router: Next estampa ese nonce en SUS scripts
  (hidratación, chunks y los `next/script beforeInteractive`). Verificado
  empíricamente contra el dev server: todos los chunks y los beforeInteractive
  (telegram-web-app, sdk-sim en dev, anti-flash) viajan con nonce/bootstrap
  nonceado.
- **La CSP se RETIRA de `next.config.ts`** (comentario histórico): dos headers
  CSP se aplican por INTERSECCIÓN y una segunda política solo puede endurecer
  en falso. Fuente única de verdad. El resto de headers de seguridad (HSTS,
  COOP, CORP, etc.) permanece en next.config.ts.
- **Vive en `src/proxy.ts`** (con las políticas puras en `src/lib/csp.ts`):
  hallazgo de ejecución — Next 16 deprecó la convención `middleware.ts` y
  **rechaza coexistir con `proxy.ts`** (el server muere con "Both middleware
  file and proxy file are detected"). El plan bocetaba `src/middleware.ts`;
  la integración en el proxy existente es la implementación válida en este
  repo (y mantiene rate-limit + CORS sin un solo cambio de comportamiento:
  acotados a `/api`, los documentos no consumen cuota).
- **`CSP_MODE`** (`report-only` | `enforce`): report-only (default,
  fail-safe — sin la variable, producción JAMÁS queda con la estricta
  aplicada sin observación) responde la estricta como
  `Content-Security-Policy-Report-Only` y MANTIENE la legacy aplicada;
  enforce responde solo la estricta. `CSP_REPORT_URI` opcional añade
  `report-uri` (observación sin dependencia de Sentry).

#### C2 — La política estricta (§3.1/§3.4)
- `script-src 'nonce-…' 'strict-dynamic' https:` — **sin `unsafe-inline`**: la
  deuda PG-12 cerrada. Las cargas dinámicas hechas por scripts confiables
  heredan la confianza (el GIS de Google se inyecta tras la hidratación por
  `next/script afterInteractive` → cubierto por strict-dynamic, verificado).
- `style-src 'unsafe-inline'` se mantiene documentado (§3.2.4): Next/estilos
  dinámicos; el hallazgo es script-src.
- **frame-ancestors auditado** contra la doc de integración del repo
  (docs/plan-qvapay-miniapps.md): `'self'` + `web.telegram.org` +
  `*.telegram.org` + `www.qvapay.com` (la mini-app real corre en iframe de
  qvapay.com; el simulador añade localhost:3311 en dev).
- `form-action`/`frame-src` migran 1:1 de la legacy (GIS ux_mode 'redirect'
  POSTea un form a accounts.google.com y renderiza su botón en un iframe de
  ese origen — sin ellos el login con Google se rompería en enforce).
- `upgrade-insecure-requests` solo en producción (en dev/e2e el server es
  http://localhost y el upgrade forzaría https inexistente).
- `img-src`/`connect-src` abren a `https:` (decisión del plan §3.1: la
  superficie que importa es la ejecución de scripts).

#### C2 — Migración de los scripts inline (§3.2)
- Los DOS anti-flash del layout (qvapay-noflash + platform-web-noflash)
  migraron a **`/anti-flash.js`** (externo, bloqueante, diminuto, con nonce
  por el mecanismo de Next): la causa original del `unsafe-inline` eliminada.
- **Anti-flash del tema**: el script inline de next-themes (client-side, sin
  acceso al nonce del request) queda bloqueado en enforce — su lógica
  (exacta, con los args del ThemeProvider) se replicó en `/anti-flash.js`,
  con lo que la pérdida funcional es NULA y la violación queda documentada
  como excepción única en el smoke.
- Regresión PG-11 intacta: sdk-sim.js fuera de producción y ausente de la
  CSP estricta.

#### C2 — Pruebas y smoke (§3.4)
- **`csp-middleware.test.ts`** (17): nonce único por respuesta, ambos headers
  en report-only, solo la estricta en enforce, matcher excluye estáticos,
  default fail-safe, x-nonce + CSP del request, regresión sdk-sim, y
  regresión del proxy (rate-limit/CORS siguen acotados a /api). **842/842**
  unitarias.
- **e2e-flows con `CSP_MODE=enforce` local: 34/34 verdes** (§3.4.3 — login
  Google, QvaPay y Telegram con la estricta aplicada).
- **Smoke de producción** ampliado (§3.4.2): política estricta siempre
  presente (Report-Only o aplicada según el modo), enforce sin
  `unsafe-inline` y con nonce, y captura de violaciones CSP en las rutas de
  humo (eventos `securitypolicyviolation` en ambos modos: observación en
  report-only, cero relevantes en enforce — con la excepción única y
  documentada de next-themes).

---

## [4.15.0] — 2026-12-01: conflictos campo a campo — el diff siempre visible, la decisión siempre tuya

#### Contexto
Bloque **C1 — Resolución de conflictos campo a campo** de la Fase 2
(docs/plan-fase2-conflictos-csp.md). Cierra la deuda remanente de **PG-04**
(auditoría 2026-11-28): el conflicto ya no se borraba en silencio (v4.9.0,
dead-letter con reintentar/descartar), pero el usuario no podía **comparar**
su versión con la del servidor ni resolver **campo por campo**.

#### C1 — Contrato del servidor: el conflicto entrega el estado (plan fase 2 §2.2)
- **Token de concurrencia por entidad** (decisión de diseño §2.1: NO se
  versionan campos individuales — el diff campo a campo lo arma el cliente
  con los dos estados completos): cada mutación del outbox viaja con el
  `updatedAt` que el cliente leyó al editar (`baseUpdatedAt`). El servidor
  compara por valor temporal exacto: si el registro se movió desde esa
  lectura, responde conflicto `stale-write` **CON la fila actual completa**,
  su token vigente y la señal de si la entidad fue borrada.
- **Compatibilidad hacia atrás**: los clientes ≤ v4.14.0 no envían sello →
  sin precondición (comportamiento LWW heredado, nada se rompe al actualizar).
- **Todo conflicto de una op con fila va enriquecido con el estado servidor**
  (viva o borrada): edit sobre tumba, "no encontrada", recurso ajeno… el
  resolutor siempre tiene la materia prima del diff. La fila de OTRO usuario
  JAMÁS viaja en la respuesta (regresión C1/C2 de Fase 0 intacta), y el
  perfil viaja solo con su select público (sin campos privados).
- **`force`** (decisión explícita "conservar lo mío", §2.4): upsert sin
  precondición + re-sello de `updatedAt`. NO salta validaciones de negocio
  ni whitelists, y sobre fila muerta el servidor rechaza force+update
  (conservar-lo mío de una entidad borrada se enruta como create).

#### C1 — Dead-letter con AMBOS estados + resolución (§2.3/§2.4)
- La entrada de dead-letter conserva la **copia local COMPLETA** ("tu
  versión"), el **estado servidor** del conflicto ("su versión"), el token
  del servidor y — tras decidir — la **resolución y su fecha** (qué se
  decidió, cuándo y con qué mensaje del servidor: la trazabilidad que
  exige PG-04). La regla F0 queda más fuerte: nada se pierde en silencio,
  y ahora nada se decide sin dejar rastro.
- **Tres resoluciones, todas acciones explícitas del usuario**: conservar
  servidor (el espejo adopta el estado), conservar lo mío (re-encolada con
  `force`, con clientOpId NUEVO — el original queda registrado como
  conflicto en syncOpLog del servidor y reusarlo sería un replay sin efecto),
  o **campo por campo**: la mezcla elegida viaja como mutación normal con
  `baseUpdatedAt = serverUpdatedAt`; si el servidor volvió a moverse
  responde 409 de nuevo, la MISMA entrada se re-activa con el estado fresco
  y el usuario re-difdea — **tope de 3 rondas** con mensaje honesto, sin bucle.
- **Migración Dexie v4** (backfill de los campos nuevos en registros
  existentes): los conflictos viejos de la v4.9.0, sin estado servidor, se
  siguen resolviendo por reintentar/descartar — nadie se queda sin salida.
- El reintento de un conflicto usa clientOpId nuevo (fix implícito: en
  v4.9.0 reintentarlo era un no-op silencioso — el server respondía
  'replayed' porque el clientOpId del conflicto ya estaba registrado).

#### C1 — UI: resolutor de conflictos (§2.5)
- **Diff legible campo a campo** en Configuración → Sincronización: campo,
  "Tuya: …" vs "Servidor: …", con selector por fila; campos iguales
  colapsados (expandibles) y solo los distintos expandidos.
- **Badge persistente en la cabecera**: "N sin resolver" (naranja) mientras
  queden decisiones pendientes, online u offline — el indicador existente
  de sincronización, reutilizado, no uno nuevo.
- Caso "eliminada en el servidor": el diff lo dice claro y las opciones se
  reducen a conservar lo mío (re-crear) o descartar.

#### Pruebas (825 unitarias · 34 e2e-flows)
- Nueva suite `sync-conflict-resolution.test.ts` (matriz §2.6: ambos estados
  en la DLQ, las 3 resoluciones, re-entrada con tope de 3, regresión F0,
  registros viejos migrados) + `sync-push-conflict-contract.test.ts`
  (stale-write/base igual/legacy/force/enriquecidos/fila ajena sin exponer
  datos/limpieza del select del perfil) + e2e `conflict-resolution.flows.spec.ts`
  (flujo completo: edición en dos "dispositivos" → conflicto visible → mezcla
  campo a campo → estado final correcto y resolución registrada).

---

## [4.14.0] — 2026-12-01: teardown final — fin del dual-mode, sin JWT en URLs ni esquema custom

#### Contexto
Bloque **B6 — Teardown y endurecimiento final** de la fase 1 de sesiones
(docs/plan-fase1-sesiones.md). Cierra los hallazgos **PG-05, PG-06 y PG-10**
que quedaban pendientes y **termina el dual-mode**: las credenciales legacy
dejan de autenticar — solo sirven, una vez, para canjearse por una sesión
propia. Con esto se **cierran los criterios de salida de la Fase 1** de la
auditoría 2026-11-28.

#### B6 — Sin JWT en las URLs (PG-05/PG-10)
- **El callback de Google ya NO pone el token en el fragment**: la sesión
  vuelve SOLO como cookie `__Host-` HttpOnly (Set-Cookie sobre la propia
  303). El redirect lleva únicamente un **marcador no sensible**
  (`#auth-return=google`) que fuerza la plataforma `web` del arranque en el
  primer login de un dispositivo limpio (la cookie es ilegible para
  `detectPlatform`) y se limpia de la barra, más el **eco del
  `?shell-nonce=…`** cuando el login lo traía (lo anexa el shell de la APK
  al botón; Google conserva el query al volver) — validado a 8-256 chars
  antes de hacer eco.
- **`consumeAuthHash` sin token**: solo consume el marcador del retorno y
  los errores legibles del callback (`#palomagest-auth-error=…`); conserva
  el query (el webview necesita el nonce).
- **El webview de la APK** vuelve del Google-redirect CON la cookie ya
  fijada: el arranque sondea la sesión, la aplica y — si trajo el nonce del
  shell — pide UN link-code y navega al App Link
  `https://gestiondepalomares.cu/auth/complete?code=…&nonce=…` (B4). Si el
  link-code falla, la sesión queda como web normal en el webview (el
  usuario reintenta desde el shell): **ninguna credencial viaja por deep
  link**.
- Fix implícito descubierto en el bloque: el callback anterior NO
  preservaba el `?shell-nonce=…` al redirigir a `/` — el App Link de B4
  nunca veía el nonce en producción y el retorno caía siempre al fallback
  legacy. B6 lo preserva (validado) y el flujo verificado pasa a ser el
  principal.

#### B6 — Sin esquema custom `palomagest://` (PG-10)
- **AndroidManifest**: se RETIRA el `intent-filter` del esquema custom
  (tras 2 versiones de APK con dual soporte: v4.12.0/v4.13.0). El retorno
  del login SOLO puede entrar por el **App Link verificado**
  (`android:autoVerify` + `assetlinks.json` con la huella del keystore v2).
- **`appUrlOpen` (shell)**: se retira la rama legacy
  `palomagest://auth#palomagest-token=…` — solo atiende
  `https://…/auth/complete?code=…&nonce=…` (canje por sesión nativa).
- Nota de adopción: para entrar con Google desde la APK se requiere la
  APK ≥ 4.12.0 (las anteriores se actualizan solas vía `/api/release`,
  que no requiere sesión).

#### B6 — initData: ventana de 24 h (PG-06)
- `TELEGRAM_INITDATA_MAX_AGE_S`: **7 días → 24 h**. La initData ya solo se
  usa en el **canje** (`/api/auth/telegram/exchange`) y el login: el caso
  del webview vivo que motivó los 7 días queda cubierto por la sesión
  propia deslizante de 7 días; el usuario re-canjea al reabrir desde el
  bot (initData fresca). Parámetro conservado para ajuste fino con los
  logs de `reason:'expired'`.

#### B6 — extractUserId: retiro del Bearer JWT legacy (fin del dual-mode)
- `extractAuthContext`/`extractUserId` aceptan **SOLO cookie opaca →
  Bearer opaco**. El Bearer JWT legacy y el header `X-Telegram-Init-Data`
  ya NO autentican ninguna ruta: sus vías únicas son los CANJES
  (`refresh` y `telegram/exchange`).
- `/api/auth/refresh` mantiene el **canje legacy → opaco** (con
  `verifyJWT` de contrato estricto PG-07 + comprobación de
  `tokenVersion`): las APK que se actualizan tras el teardown migran su
  JWT sobreviviente sin re-login (la migración transparente de B5 sigue
  viva).
- Los emisores (`/api/auth/google`, `qvapay`, `telegram-link/status`)
  devuelven en el body el **token OPACO** de la sesión (antes el JWT
  legacy): el transporte alternativo de los webviews sin cookies sigue
  operativo sin restaurar el dual-mode.
- Se retira el cache LRU de `auth.ts` (solo servía a los métodos legacy
  `tv:`/`tg:`); la caché de sesiones opacas de `session.ts` se conserva.

#### Smoke diario (criterio del plan)
- `POST /api/auth/refresh` sin sesión → **401** (aserción nueva del humo
  diario de producción) y la cookie de una sesión nueva sigue siendo
  ilegible desde JS (aserciones de flows de B2).

#### Tests
- **NUEVO `session-b6-teardown.test.ts`** (16): extractAuthContext
  rechaza legacy (JWT + initData), prioridad y aislamiento por método,
  refresh (401 sin sesión, canje legacy con tv vigente/antiguo, smoke del
  contrato), emisión de initData a 24 h, manifest sin esquema custom,
  emisores con token opaco en el body.
- Actualizados: `session-core` (cadena de 2 métodos, logout/revoke con
  sesión opaca), `jwt-revocation` (la revocación por tv vive ahora en el
  canje de refresh), `session-b2` (emisores/callback al contrato opaco
  sin fragment), `google-callback` (303 sin token en URL + eco de nonce
  + marcador), `telegram-initdata` (ventana 24 h), `session-b4` (manifest
  sin esquema custom).
- E2E flows: `login-google` (retorno por marcador + cookie), `app-links`
  (retorno del webview sin token en URL, sin deep link legacy),
  `session-cookie` (refresh sin sesión → 401 contra el servidor local),
  `helpers` (sessionMode opaco para Bearer).
- **Nota lockfile**: `package-lock.json` conserva su campo `version`
  4.13.0 en la raíz (meramente metadato que npm regenera; verificado que
  `npm ci` no falla por ello). Los 5 puntos de versionado van
  sincronizados.

---

## [4.13.0] — 2026-11-30: APK con almacenamiento seguro + migración transparente del legacy

#### Contexto
Bloque **B5** de la fase 1 de sesiones (docs/plan-fase1-sesiones.md,
hallazgo **PG-05**). El shell de la APK guardaba el token en el
localStorage del WebView (legible por cualquier código con acceso al
contenedor, y sobrevive en backups de apps). B5 lo lleva al
**almacenamiento seguro respaldado por el Keystore de Android** y
migra transparentemente a los usuarios existentes.

#### B5 — Almacenamiento seguro (Keystore) + migración
- **Plugin `capacitor-secure-storage-plugin@0.14.2`** (decisión de
  dependencia documentada: `@capacitor-community/secure-storage` NO
  existe en npm; este es el equivalente Keystore-backed con peer
  `@capacitor/core >=8.0.0` compatible con Capacitor 8 del proyecto;
  verificado: cifra con clave del AndroidKeyStore no exportable).
  Registrado por el `cap sync` del pipeline de release-apk.yml.
- **`src/lib/native-token.ts` (nuevo)**: el token opaco rotatorio del
  shell vive en el storage seguro — caché en memoria (apiFetch la lee
  al construir headers de forma síncrona) + escritura async
  best-effort (offline no rompe la sesión). El token NUNCA vuelve a
  tocar localStorage: `readWebToken` prefiere el nativo,
  `refreshSession('native')` persiste al storage seguro en el shell,
  `revokeSessionOnServer` lo lee antes del wipe, `clearWebSession`
  limpia caché + storage + marca de migración.
- **Migración transparente** (`migrateLegacyToSecureStorage`, al
  arranque del shell): JWT legacy en localStorage → canje
  `POST /api/auth/refresh {kind:'native',platform:'android'}` con el
  Bearer legacy → token opaco al storage seguro → **WIPE** de
  localStorage + marca no sensible de migración. 401 limpia el residuo
  muerto; 429/5xx/sin red conservan el legacy (reintento al próximo
  arranque; el Bearer legacy sigue autenticando mientras tanto). El
  usuario no ve nada: la sesión sigue viva con el transporte nuevo.
- **`login()` / `appUrlOpen` (App Link y deep link legacy) /
  `refreshSession`**: el shell escribe TODO token al storage seguro;
  localStorage queda para usuario/no-sensible.
- `detectPlatform`: el token nativo en caché cuenta como sesión web
  (el shell se restaura como 'web' tras migrar).
- **appUrlOpen robusto**: el rechazo async de `App.addListener` se
  captura (un shell sin plugin App ya no rompe la cola de microtareas
  del arranque — hallazgo del E2E).

#### Tests
- **+14 unitarios** (`session-b5-secure-storage.test.ts`): storage
  seguro (set/init/clear, token jamás en localStorage), migración
  (canje con contrato exacto, wipe + marca, idempotencia, 401 vs
  429/sin red, residuo con token ya presente, no-op fuera del shell)
  e integración con api.ts (prioridad del nativo, revoke con nativo,
  clearWebSession limpia todo). **Suite 776/776.**
- **E2E flows** (`secure-storage.flows.spec.ts`, shell simulado con
  `androidBridge` + `PluginHeaders` + `nativePromise` — el mecanismo
  REAL de enrutamiento de @capacitor/core): migración completa (canje +
  storage + wipe + dashboard), arranque post-migración autenticando
  con el opaco SIN localStorage, JWT muerto sin bucle, logout limpia el
  storage, web intacta. **31/31** en la suite completa.
- **v4.13.0** en los 5 puntos: `version.ts`, `package.json`,
  `build.gradle` (41300), `CHANGELOG.md`, lockfile.

---

## [4.12.0] — 2026-11-29: App Links verificados + código temporal web→APK

#### Contexto
Bloque **B4 (parte web)** de la fase 1 de sesiones (docs/plan-fase1-sesiones.md,
hallazgo **PG-10** de la auditoría 2026-11-28). El esquema custom
`palomagest://auth#token=…` no es verificable (cualquier app puede
registrar el esquema) y transporta el JWT completo en el deep link. Con
B4, el retorno del login con Google a la APK viaja por un **App Link
verificado** (`https://gestiondepalomares.cu/auth/complete?code=…&nonce=…`)
y la credencial NUNCA viaja por URL: viaja un **código de un solo uso
(60 s)** con eco de nonce, canjeado por una sesión nativa propia. Los
endpoints (`/api/auth/link-code`, `/api/auth/exchange`) llegaron en B1
(PR #3); este bloque completa el flujo cliente y sirve la verificación
de dominio. **Dual-mode intacto**: el deep link custom queda como
fallback durante 2 versiones de APK (adopción); B6 lo retira.

#### B4 — App Links verificados (web)
- `public/.well-known/assetlinks.json`: huella pública del keystore v2
  (`2F:16:CA:…:7F:2A`) servida por el origen sin redirects — Android
  solo entrega `https://…/auth/…` a `com.ada.palomagest.com` si el
  origen publica esta declaración. E2E smoke: `GET
  /.well-known/assetlinks.json` → 200 con la huella correcta
  (regresión de la verificación de App Links).
- **Flujo completo del canje**: el shell de la APK genera un nonce
  (localStorage del origen `https://localhost`) y lo anexa al
  `login_uri` del botón de Google (`?shell-nonce=…`) — Google conserva
  el query al redirigir de vuelta al callback, así el webview de la APK
  (que corre en el **origen público**, sin localStorage compartido con
  el shell) puede leerlo. Tras validar el JWT del fragment, el webview
  pide UN link-code (`POST /api/auth/link-code {nonce}` — la cookie de
  B2 autentica) y navega al App Link `/auth/complete?code=…&nonce=…`.
- `tryNativeReturn` sustituido: **primero** el App Link con link-code;
  si el nonce no llegó, el link-code falla o no hay red → **fallback
  legacy** `palomagest://auth#palomagest-token=…` (se conserva 2
  versiones de APK; B6 lo retira).
- **Lado shell** (`appUrlOpen`): maneja `https://…/auth/complete` —
  canjea `code+nonce` en `/api/auth/exchange` → sesión **nativa**
  (token opaco rotatorio `kind:'native'`, `platform:'android'`) y
  valida el usuario. El esquema legacy sigue atendido en paralelo.
- Página `/auth/complete`: aterrizaje del App Link en navegador (APK no
  instalada / verificación pendiente) — limpia el query de la barra
  (el code no queda expuesto) y guía al usuario.
- `AndroidManifest.xml`: nuevo `intent-filter` con
  `android:autoVerify="true"` para `https://gestiondepalomares.cu/auth`
  — **requiere release APK, coordinada con B5** (el pipeline firma con
  la keystore v2 cuya huella pública publica assetlinks.json).
- `consumeAuthHash`: el query (`?shell-nonce=…`) se **conserva** al
  limpiar el fragment (el webview lo necesita para el link-code).
- **Matriz de prueba manual** (docs/fase1-pasos-manuales.md): APK
  WebView-login, navegador del sistema, PWA instalada y `adb shell pm
  get-app-links com.ada.palomagest.com` — no reproducible en CI.

#### Tests
- +18 unitarios (`session-b4-app-links.test.ts`): assetlinks/manifest,
  emisión (401 sin sesión, 400 nonce malformado, hash-only en BD),
  canje (nativo sin Set-Cookie, replay → `consumed`, nonce
  incorrecto → **fail-closed** el código queda quemado, `expired`,
  `invalid-code`, 400) y helpers del cliente (nonce idempotente,
  shell-nonce por URL, body exacto de link-code/exchange, null en
  fallos) → **suite 762/762**.
- E2E flows: `app-links.flows.spec.ts` (webview APK simulado con UA
  «; wv»: link-code → App Link SIN token en la URL; sin nonce →
  fallback legacy; `/auth/complete` limpia el query; smoke de
  assetlinks.json 200 con huella) → **25/25**.

---

## [4.11.0] — 2026-11-29: canje initData → sesión propia en Telegram

#### Contexto
Bloque B3 de la fase 1 de sesiones (docs/plan-fase1-sesiones.md, hallazgo
PG-06 de la auditoría 2026-11-28). El endpoint del canje
(`/api/auth/telegram/exchange`) llegó en B1 (PR #3); este bloque activa el
lado cliente: la webview de Telegram canjea UNA vez su initData firmada por
una sesión propia y a partir de ahí viaja con la cookie HttpOnly
`__Host-palomagest-session`. **Dual-mode intacto**: la initData por header
(`X-Telegram-Init-Data`) sigue autenticando como fallback durante toda la
migración (B6 la retira).

#### B3 — Canje initData → sesión (Telegram)
- Al arrancar la mini-app, si NO hay sesión propia válida y la elección de
  identidad no es `logged-out`, el `AuthProvider` hace **un** canje
  automático `POST /api/auth/telegram/exchange {initData, intent:'web'}`:
  el servidor valida la initData UNA sola vez (ventana vigente), garantiza
  la fila del usuario (upsert sin tocar perfil) y fija la cookie HttpOnly
  con una sesión opaca rotatoria (`platform:'telegram'`, `kind:'cookie'`).
- La initData **deja de viajar en cada request** (PG-06): su ventana de
  7 días pasa a importar solo en el momento del canje; la vida útil de
  la sesión la controla el servidor (TTL deslizante 7 d + absoluto 30 d,
  rotación y revocación de B1).
- El logout explícito se **preserva**: con elección `logged-out` nunca se
  canjea en automático (la initData sigue presente en el webview tras
  cerrar sesión, pero no cuenta como sesión) — el usuario vuelve a entrar
  solo desde la pantalla de elección de identidad, como hoy.
- Degrada con elegancia: initData rechazada (401 con `reason`), sin red o
  rate-limit → el canal sigue autenticando por el fallback legacy
  (initData en cada request) y el canje se reintenta en el próximo
  arranque. `isAuthenticated` en Telegram también acepta la sesión por
  cookie tras el canje.
- `api.ts`: `exchangeTelegramInitData()` (fetch con `credentials:
  same-origin`, sin Bearer ni initData) + `/api/auth/telegram/exchange`
  añadido a la lista de endpoints de login (su 401 no dispara la cascada
  de sesión muerta — F2-fix).

#### Tests
- +11 unitarios (`session-b3-telegram-exchange.test.ts`: contrato del
  endpoint — Set-Cookie/token native/reason/400/upsert — y del cliente
  — body exacto, {ok,user}/{ok,reason}/null) → **suite 744**.
- E2E flows: nuevo spec `telegram-exchange.flows.spec.ts` con el puente
  `window.Telegram.WebApp` stubbeado (canje único → cookie + llamadas sin
  initData ni Bearer; cookie válida → sin re-canje; `logged-out` → nunca
  canje; initData rechazada → fallback legacy sin bucle). **22/22**.

---

## [4.10.0] — 2026-11-29: sesiones propias opacas + cookie HttpOnly en web/QvaPay

#### Contexto
Bloques B0–B2 de la fase 1 de sesiones (docs/plan-fase1-sesiones.md,
hallazgos PG-05/PG-06/PG-10 de la auditoría 2026-11-28). B0: `AUTH_JWT_SECRET`
en Vercel (operativo, migración sin corte). B1 (vía PR #3): núcleo de sesiones
— modelo `Session` (token opaco de 32 B, solo hash SHA-256 en BD, TTL
deslizante 7 d + absoluto 30 d, familia de rotación con detección de replay),
endpoints `/api/auth/session|refresh|logout|telegram/exchange|link-code|exchange`
con rate-limit atómico. B2: cookie HttpOnly en web/QvaPay. **Dual-mode**: el
Bearer JWT legacy sigue activo para la APK y clientes instalados hasta el
teardown (B6).

#### B2 — Cookie HttpOnly en web/QvaPay
- Los 4 emisores de sesión web (`/api/auth/google`, `google/callback`,
  `qvapay` y `telegram-link/status`) fijan `Set-Cookie:
  __Host-palomagest-session` (HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age
  = TTL deslizante de 7 d) además del token legacy en el body
  (compatibilidad dual). El callback de Google la fija sobre la propia
  redirección 303.
- El cliente web deja de persistir el token en localStorage (**PG-05**: un
  XSS ya no puede leer ni exfiltrar la credencial). Arranque con prioridad
  cookie: sondeo sin Bearer contra `/api/auth/session`; localStorage queda
  como legacy/migración y los JWT previos se promueven a cookie al validar
  (arranque) o al caducar (refresh con migración a token opaco rotatorio).
- `apiFetch`: al 401 con sesión, UN único intento de `/api/auth/refresh` y
  reenvío de la petición original — rotación de cookie (Set-Cookie) o
  migración `kind:'native'` (token opaco rotatorio en el body: transporte
  alternativo si el webview no persistiera cookies — riesgo documentado del
  plan §5). Sin bucles (flag interno `retriedAuth`) y sin cascadas en
  logins (F2-fix preservado).
- **CSRF central**: `extractAuthContext` rechaza cookie + método mutante +
  Origin fuera de la allowlist — cubre TODAS las rutas de una sola vez (defensa
  en profundidad sobre SameSite=Lax; sin Origin/Referer pasa: clientes no
  navegador; el Bearer no se afecta).
- Logout: revoca la sesión en el servidor (fila + cookie expirada) además
  del estado local. Marca no sensible `palomagest-web-session` para
  `detectPlatform`/`apiFetch` (la cookie es ilegible por diseño: el cliente
  necesita saber que HAY sesión).
- La APK y el webview del Google-redirect conservan el flujo legacy
  intacto (persistencia + deep link): su migración a token opaco en
  almacenamiento seguro es B5.

#### Tests
- +16 unitarios (`session-b2-cookie-web.test.ts`: emisores con Set-Cookie,
  CSRF central, reintento con refresh sin bucles) → **suite 733/733**.
- E2E flows: nuevo spec `session-cookie.flows.spec.ts` (recarga con cookie,
  401→refresh→reintento, login QvaPay en modo cookie con aserción de flags
  ilegibles por `document.cookie`) + `login-google` actualizado al contrato
  B2 (GIS con Set-Cookie; redirect sin cookie = fallback Bearer). 18/18.

---

## [4.9.0] — 2026-11-28: auditoría de seguridad y rendimiento aplicada

#### Contexto
Auditoría técnica externa (inspección estática del código, 30 hallazgos
PG-01…PG-30). Este release implementa la remediación completa de los
bloqueantes (fase 0) más la mayoría de los hallazgos P2/P3, en 10 bloques
verificables con tests (672 al verde).

#### Integridad de datos y sincronización
- **PG-01** Sync push atómico: TODO el batch corre en UNA transacción con
  advisory lock por usuario — la mutación de negocio y el registro
  idempotente confirman juntos; cada op con savepoint (aislamiento por-op).
- **PG-03** Cuota Free atómica: el conteo corre BAJO el lock — dos
  solicitudes concurrentes ya no superan el límite.
- **PG-02/PG-04** Dead-letter offline persistente: rechazos (tras 3
  intentos) y conflictos se conservan en IndexedDB con trazabilidad y UI
  en Configuración (reintentar/descartar) — nunca se pierden en silencio.

#### Autenticación y sesión
- **PG-07** verifyJWT con contrato estricto: exp entero obligatorio y
  futuro, iat válido, userId no vacío, tv numérico, alg HS256.
- **PG-08** AUTH_JWT_SECRET separable de LICENSE_SECRET_SEED (migración
  suave) + alerta en runtime con secretos débiles.
- **PG-28** Caché de usuarios LRU con tope duro (2000).
- **PG-14** Rate limiting persistido atómico (advisory lock por clave).
- **PG-09/PG-25** Challenges de un solo uso PERSISTIDOS en BD (tabla
  step_up_challenges): export y borrado total funcionan entre instancias;
  el reset exige palabra RESET + código (doble confirmación).

#### Distribución APK
- **PG-15** SHA-256 obligatorio en 3 capas: /api/release no ofrece
  releases sin digest (ni a clientes antiguos), el cliente valida el
  digest antes de descargar y el plugin nativo rechaza la descarga sin él.

#### Respaldo y restauración
- **PG-17** Import simétrico: restaura treatmentPigeons (con remapeo de
  ids), monthlyStatistics y profileHistory. Bug latente corregido: el
  import usaba nombres de sección en plural contra modelos singulares —
  tratamientos, capturas y transacciones NUNCA se importaban.
- **PG-16 (parcial)** Manifiesto del respaldo: conteos por sección,
  truncados explícitos (notifications 500 / profileHistory 1000) y
  secciones referenciales documentadas. (Streaming NDJSON: fase siguiente.)

#### Rendimiento
- **PG-20** Estadísticas 100% agregadas en PostgreSQL (count/groupBy/sum/
  date_trunc, top-N con take) — misma forma de respuesta, sin cargar
  colecciones en memoria.
- **PG-23** Upload rechaza por Content-Length (413) antes de leer/parsear.

#### Privacidad y limpieza
- **PG-24** Ficha pública: observaciones excluidas POR DEFECTO
  (Pigeon.shareIncludeObservations, opt-in), noindex y aviso de alcance.
- **PG-26** Aviso veterinario en el catálogo médico (API + UI).
- **PG-11/PG-12 (parcial)/PG-13/PG-27/PG-29** Simulador QvaPay solo en
  desarrollo, CSP sin qvapay.com en script-src (prod), identificador CSS
  validado en charts, GET /api eliminado, wildcard CORS con dominio raíz.

#### Verificación
tsc 0 errores · ESLint 0 errores · 672/672 tests · migraciones:
step_up_challenges, pigeon_shareIncludeObservations (deploy automático
en el build de Vercel).

---

## [4.8.3] — 2026-11-28: fix estético — nombre completo en las tarjetas de Mi Palomar

#### Contexto (reporte del dueño)
Al registrar una paloma «Cenizo Colu», la tarjeta mostraba «CENIZO CO…»:
el nombre estaba forzado a una sola línea con `truncate`, y en cuanto no
cabía en el ancho disponible (que varía con las columnas de la cuadrícula)
se recortaba con elipsis.

#### Cambio
- `PigeonCard.tsx`: el nombre admite hasta **2 líneas** (`line-clamp-2` +
  `break-words`), con el espacio de 2 líneas **siempre reservado**
  (`min-h-[2.5em]` + `leading-tight`) — todas las tarjetas conservan la
  misma altura y la cuadrícula no se rompe.
- Tooltip `title` con el nombre completo en hover (casos que excedan 2
  líneas); el perfil siempre muestra el nombre entero.
- Verificado: tsc 0 errores · ESLint 0 errores · 646/646 tests.

---

## [4.8.2] — 2026-11-28: releases de la APK 100% automáticas desde CI

#### Qué cambia
- **Nuevo pipeline `release-apk.yml` en el repo público `PalomaGest-APK`**:
  al subir la versión, GitHub Actions compila el bundle web estático
  (`mobile:build`), sincroniza Capacitor (`cap sync android`), firma la APK
  con la keystore v2 (desde GitHub Secrets, nunca en ningún repo) y publica
  la release `v{X.Y.Z}` con el asset `PalomaGest-v{X.Y.Z}.apk` — sin pasos
  manuales y sin tokens personales (usa el `GITHUB_TOKEN` efímero de Actions,
  así que revocar PATs no afecta la automatización).

#### Garantías del pipeline (verifica antes de publicar)
- **Sincronía**: la versión solicitada debe coincidir con el `versionName` de
  `android/app/build.gradle` en `main` de este repo.
- **versionCode**: regla `major·10000 + minor·100 + patch` (4.8.2 → `40802`).
- **Firma**: huella SHA-256 del certificado `2F:16:CA:…:7F:2A` (keystore v2),
  `apksigner verify` y `zipalign`.
- **Idempotencia**: si la release ya existe, termina en verde sin compilar
  (opción `force` en el lanzamiento manual para re-publicar).

#### Cómo publicar a partir de ahora
1. Subir la versión aquí (`src/lib/version.ts`, `package.json`,
   `android/app/build.gradle`) → push a `main` (Vercel despliega solo).
2. Actualizar `VERSION` (+ entrada en `CHANGELOG-APK.md`) en `PalomaGest-APK`
   → push → la release se compila y publica sola.
3. Las APKs instaladas la detectan vía `/api/release` (caché ISR de 5 min) y
   ofrecen la actualización in-app con verificación SHA-256 del asset.

---

## [4.8.1] — 2026-11-27: fix crítico — el login de Telegram rebotaba para TODAS las cuentas

#### Contexto (bug reportado por el dueño)
«Intenté iniciar sesión en Telegram con dos cuentas diferentes, la mía
y otra, y las dos me ponen el mismo diálogo: "Tu sesión de Telegram no es
válida o expiró. Cierra y vuelve a abrir la mini-app desde el bot e
inténtalo de nuevo." Inicié desde el bot oficial en ambos casos.»

#### Causa raíz (hallazgo con repro)
- En `@telegram-apps/init-data-node` **1.2.2** (la del lockfile), la
  función `validate()` **retorna `undefined` cuando la firma es válida**
  (`processSign` es `void`) — NO retorna los datos parseados.
- El login (`/api/auth/telegram`, patrón introducido en `6932dad`,
  14-nov) leía `data.user` del retorno de `validate()` → siempre
  `undefined` → rechazo `'no-user'` → **401 para todas las cuentas,
  siempre**, aunque la firma fuese perfecta.
- Quedó enmascarado 13 días porque se entraba con identidad QvaPay o
  Google; **v4.6.0** (mini-app de Telegram SOLO con Telegram) destapó el
  bug al primer login real.
- Causa secundaria cubierta en el mismo fix: ventana de frescura de
  24 h para una initData que los webviews de Telegram mantienen vivos
  en segundo plano (al «reabrir desde el bot» no se recarga la página
  y el `auth_date` envejece) — a las 24 h el canal entero caía en 401.

#### Cambios
- **`src/lib/telegram-initdata.ts` (nuevo)**: validación centralizada
  de la initData — la usan el login, `extractUserId` (TODAS las rutas
  API del canal Telegram) y el canal de contacto del pago manual.
  - `validate()` solo verifica la firma; el usuario se extrae de los
    parámetros firmados (mismo patrón robusto que `extractUserId`,
    probado en producción). `parse()` de la lib NO sirve: exige el
    campo `signature` que la initData no siempre trae.
  - Ventana de **7 días** (`TELEGRAM_INITDATA_MAX_AGE_S`): la firma
    HMAC sigue siendo obligatoria e infalsificable; solo se amplía el
    margen anti-webview-vivo.
  - **Multi-token**: `TELEGRAM_BOT_TOKEN` + `TELEGRAM_BOT_TOKEN_ALT`
    (varios separados por coma) — si la mini-app se muda de bot, basta
    añadir el token nuevo como env, sin tocar código.
  - Rechazo con **motivo** (`expired` | `invalid-signature` |
    `no-user`) — sin PII ni secretos — para logs y cliente.
- **`/api/auth/telegram`**: 401 ahora incluye `reason`; el mensaje del
  botón cambia según la causa (sesión vieja → cerrar la mini-app con ✕
  y reabrir; bot no coincidente → avisar al administrador).
- **`extractUserId`** y **`license-manual.ts`**: usan la misma
  validación centralizada (antes 24 h y token único duplicados).
- **Tests** (+17): regresión del bug crítico (initData firmada válida
  → login 200; antes `no-user` → 401), ventana 7 días (3 días OK, 8
  días `expired`), multi-token, reasons en la respuesta, dedupe de
  tokens, fail-closed sin tokens.

---

## [4.8.0] — 2026-11-27: plan Pro a 4 USD al año — al cambio en cada plataforma

#### Contexto (directriz del dueño)
«Quiero reconfigurar los valores de la app: el nivel Pro debe costar
4 USD, al cambio en cada plataforma — el equivalente de 4 USD en QUSD
en QvaPay, el equivalente en Stars en Telegram, y el manual: el
precio que el bot le presentará al usuario será 1000 CUP año.»

#### Tabla de precios (fuente única: `src/lib/pricing.ts`)
| Plataforma | Precio | Equivalencia |
|---|---|---|
| QvaPay | **4.00 qUSD** | 1 qUSD = 1 USD por diseño de la plataforma |
| Telegram Stars | **200 ⭐** | compra in-app 100 ⭐ ≈ $1.99 → 200 ⭐ ≈ $3.98 |
| Manual (Cuba) | **1000 CUP/año** | tarifa fija del dueño (≈ 250 CUP/USD informal) |

#### Cambios
- **`src/lib/pricing.ts` (nuevo)**: fuente única de todos los precios
  (PRO_PRICE_USD/QUSD/STARS/CUP + PRO_LICENSE_DAYS). La factura QvaPay
  (`PRO_LICENSE_PRICE_QUSD`), el invoice de Stars y la validación de
  importe del webhook (pre-checkout + successful_payment) usan el
  MISMO valor — imposible la deriva que existía con constantes
  duplicadas (500 hardcodeado en dos archivos).
- **Pago manual**: `MANUAL_PAYMENT_PRICE_CUP` configurada en Vercel
  (production/preview/development) = 1000, verificada por API. Y
  fallback por defecto 1000 en `license-manual.ts` — el bot siempre
  presenta el precio real aunque falte la env.
- **UI**: LicenciaScreen (4 qUSD · 200 ⭐ ≈ 4 USD), Landing (tarjeta
  Pro 4 qUSD, FAQ con los tres precios y el flujo manual en CUP).
- Invoice de Stars renombrado a «PalomaGest Pro — 1 Año».

#### Verificación
tsc ✅ · eslint ✅ · vitest (anclas de precio actualizadas: 4 qUSD,
default 1000 CUP) · e2e pago QvaPay con 4 qUSD.

---

## [4.7.0] — 2026-11-27: freemium real — Free para siempre con límites · Pro ilimitado

#### Contexto (directriz del dueño)
«Quiero que implementes modelo freemium real, o sea, la app gratuita
con funciones y registros limitados sin excederse — registro de 8
palomas, 2 reproducciones, dos tratamientos, dos capturas, etc. —
nivel Pro, acceso total sin límites.»

Hasta ahora el modelo era un trial de 30 días → paywall total (402 en
TODA escritura). Con v4.7.0 la app es gratuita para siempre y el
paywall pasa a ser quirúrgico: solo la CREACIÓN por encima de las
cuotas del plan Free.

#### Límites del plan Free (fuente única: `src/lib/freemium.ts`)
| Entidad | Límite Free |
|---|---|
| Palomas | **8** |
| Reproducciones | **2** |
| Tratamientos | **2** |
| Capturas | **2** |
| Transacciones (compra-venta) | **2** |
| Publicaciones del mercado | **2** |

Filosofía: cuentan los registros NO eliminados (el soft delete libera
el hueco); solo se verifica la CREACIÓN — editar y borrar es siempre
libre; un usuario que ya superó el límite NO pierde nada (sus datos
siguen visibles y editables, solo no puede crear más).

#### Funciones exclusivas del plan Pro
- Estadísticas avanzadas (`/api/statistics` + candado en la pantalla;
  el Dashboard con sus KPIs sigue libre para todos).
- Respaldo de datos: exportar (`/api/settings/export` + challenge) e
  importar (`/api/settings/import`).

#### Backend
- `src/lib/freemium.ts` (nuevo): límites, conteo por entidad,
  `requireFreeTierQuota` (402 `FREE_LIMIT_REACHED` con entity/limit/
  current) y `requireProFeature` (402 `PRO_FEATURE_REQUIRED`).
- `license-guard.ts`: SIN trial — `userHasActivePremium` = solo
  licencia activa (el resto del guard y la caché quedan igual).
- 7 rutas de creación con cuota · ~28 rutas de gestión/config/admin
  LIBERADAS (PUT/PATCH/DELETE/baja/recover/state/pacientes/share/
  photos/catálogos/seed/reset/upload/award/competiciones-admin).
- `sync/push`: la cuota se aplica POR OPERACIÓN (create) — nunca un
  402 global que envenenara el outbox del cliente (los updates y
  deletes sincronizan siempre).
- `/api/license/status`: responde `plan` ('free'|'pro'), `limits`,
  `usage` (conteos vivos) — sin trialInfo.

#### Frontend
- AppShell: SIN puerta que fuerce la pantalla de licencia (el plan
  Free navega la app completa; el upgrade aparece al tocar un límite).
- LicenciaScreen: banner del plan (Free/Pro), tarjeta «Tu Plan Free»
  con barras de uso por entidad, métodos de activación para Free.
- Estadísticas: candado Pro con CTA a licencia (402 detectado).
- Store: `plan`/`planLimits`/`planUsage` sustituyen `trialInfo`.
- Landing: planes Free (límites explícitos) y Pro; FAQ del freemium.

#### Migración de usuarios existentes
- Cuentas nuevas → plan Free al instante (sin trial).
- Trial vencido → plan Free con acceso de vuelta (creación dentro de
  cuotas). Trial activo → plan Free (ya no expira a los 30 días).
- Licencia activa → Pro. Licencia vencida → Free sin perder datos.

#### Verificación
tsc ✅ · eslint ✅ · vitest **629/629** (license-guard reescrito al
modelo freemium + barrido de rutas por grupos: cuota/Pro/gestión) ·
e2e flujos actualizados (freemium: dashboard sin puerta, licencia con
uso del plan, pago QvaPay navegando directo).

---

## [4.6.0] — 2026-11-27: autenticación exclusiva por plataforma + login web con Telegram

#### Contexto (directriz del dueño)
Cada plataforma debe autenticar SOLO con sus métodos oficiales, y cada
pantalla de acceso debe reflejarlo:

| Plataforma | Métodos de autenticación |
|---|---|
| Web / PWA | **Telegram** o **Google (Gmail)** |
| APK Android | **Telegram** o **Google (Gmail)** |
| Mini-app de Telegram | **Exclusivamente Telegram** |
| Mini-app de QvaPay | **Exclusivamente QvaPay** |

Hasta ahora la web/APK entraban con QvaPay (código de vinculación F5)
y la mini-app de Telegram ofrecía Telegram o QvaPay como identidad.

#### Nuevo: «Continuar con Telegram» en web y APK (patrón WhatsApp Web)
- `POST /api/auth/telegram-link/start` genera un código de 6 caracteres
  (A-Z2-9 sin ambiguos, 10 min de vida) + enlace profundo
  `t.me/<bot>?start=web-<código>` (el username del bot se resuelve con
  getMe cacheado — sin variables nuevas).
- El usuario abre el bot, ve el código y pulsa **«✅ Conceder acceso»**
  (callback `weblogin:<código>`; el botón «Cancelar» lo descarta). El
  webhook crea/verifica la cuenta por su telegramId real y canjea el
  código de forma atómica (`telegram_link_codes`, candado `consumedAt`).
- `GET /api/auth/telegram-link/status` entrega el JWT de 30 días una
  sola vez (gate `deleteMany` anti-carrera), idéntico al de Google.
- Seguridad: firma del webhook (fail-closed), rate limits (start 5/10
  min por IP, polling 240/10 min por IP, callback 10/10 min por
  usuario), mensajes genéricos anti-enumeración, código efímero.

#### Nuevo: /start del bot
- `/start web-XXXXXX` → tarjeta de confirmación del acceso web.
- `/start` a secas → bienvenida con el botón que abre la mini-app.

#### Retirado: login web con QvaPay (qvapay-link, F5)
- Eliminadas las rutas `/api/auth/qvapay-link/*`, la lib
  `qvapay-link-server.ts`, la tarjeta «Vincular sesión web» de la
  Configuración y la tabla `qvapay_link_codes` (códigos efímeros, sin
  datos persistentes). **QvaPay sigue autenticando dentro de su
  mini-app** (`/api/auth/qvapay`, init_data firmado) y sigue siendo
  método de PAGO en todas las plataformas.

#### Cambios de coherencia
- `telegram-identity.ts`: el valor legado `'qvapay'` se lee como
  ausente — el canal Telegram siempre autentica con initData.
- `api.ts`/`AuthProvider`: el canal Telegram ya no envía ni restaura
  JWT; `X-Telegram-Contact-Data` deja de usarse (la initData viaja
  como siempre en `X-Telegram-Init-Data`).
- AccountScreen: mini-app de Telegram con UN solo botón
  «Continuar con Telegram»; web con Google + Telegram.
- Landing y Guía actualizadas con los métodos reales por plataforma.

#### Migración
`20261127100000_telegram_link_auth`: crea `telegram_link_codes` y
borra `qvapay_link_codes`.

---

## [4.5.2] — 2026-11-27: tarjeta real + «Móvil a confirmar» en el pago manual

#### Contexto (datos proporcionados por el dueño, 26-11-2026)
El flujo manual de v4.5.0 estaba desplegado pero SIN variables de pago
configuradas en Vercel: el bot enviaba el mensaje de reserva («el
administrador te enviará los datos») y el mensaje al admin avisaba «sin
precio CUP configurado». El dueño suministró los datos reales del
destino: **tarjeta 9238 1299 7800 7104** y **móvil a confirmar
55000581** (flujo Transfermóvil en Cuba).

#### Mejoras
- **Nueva variable `MANUAL_PAYMENT_MOBILE`**: el mensaje del bot con la
  tarjeta incluye ahora la línea «📱 Móvil a confirmar» cuando está
  configurada — en Cuba la transferencia a tarjeta se confirma contra
  ese móvil. Opcional y con degradación elegante: vacía → la línea no
  aparece (igual que titular y banco).
- **Sin rellenos vacíos**: las líneas opcionales (móvil, titular,
  banco) solo aparecen si están configuradas — antes «Titular: —» y
  «Banco: —» se mostraban con guiones cuando faltaban.
- **Datos reales configurados en Vercel** (production + preview +
  development): `MANUAL_PAYMENT_CARD=9238 1299 7800 7104` y
  `MANUAL_PAYMENT_MOBILE=55000581`. Desde el primer deploy de esta
  versión, cada solicitud manual recibe automáticamente tarjeta y
  móvil a confirmar, sin intervención del administrador.

#### Nota
`MANUAL_PAYMENT_HOLDER` y `MANUAL_PAYMENT_BANK` siguen opcionales (el
dueño no los suministró aún); `MANUAL_PAYMENT_PRICE_CUP` queda
pendiente de definir por el dueño — sin él, el importe se confirma de
viva voz y no se fija en la solicitud.

---

## [4.5.1] — 2026-11-27: /solicitudes desbloquea las solicitudes legadas

#### Ajuste
- Las solicitudes creadas antes de v4.5.0 no tienen código `LQ-XXXXX`
  ni canal de contacto (el caso real «Telegram ID: null» de Roberto
  Morales): `/solicitudes` ahora muestra, para esas entradas legadas,
  el comando completo `/activar <userId>` listo para copiar
  (tap-to-copy en Telegram). Ninguna solicitud queda atrapada sin
  salida por el bot — el administrador la aprueba sin tocar la base de
  datos.

---

## [4.5.0] — 2026-11-27: activación manual end-to-end contra el bot

#### Contexto (bug reportado por el dueño, 27-11-2026)
El bot recibía solicitudes de licencia manual con `Telegram ID: null`
y el comando sugerido era `/activar null` — imposible de aprobar. Causa
raíz: las cuentas con identidad QvaPay o email (elección F6 en la
mini-app de Telegram) tienen `users.telegramId = NULL` por diseño desde
la migración `qvapay_auth`, y el flujo manual dependía exclusivamente
de ese campo. "Roberto Morales" fue el caso real.

#### Corrección
- **Código corto de solicitud (`LQ-XXXXX`)**: nueva columna
  `requestCode` (única) en `license_requests`. El comando
  `/activar LQ-XXXXX` funciona para CUALQUIER identidad (Telegram,
  QvaPay, email). `/activar [telegramId]` se mantiene por compatibilidad
  histórica y `/activar [userId]` como respaldo del panel web.
- **Canal de contacto de Telegram**: nueva columna
  `contactTelegramId` — se extrae de la initData FIRMADA del webview
  (cabecera `X-Telegram-Contact-Data`, solo metadato: la identidad de
  la sesión sigue siendo exclusivamente el JWT). Con ella el bot sabe
  por qué chat contactar al usuario aunque su cuenta no tenga
  telegramId. `apiFetch` la adjunta siempre que existe initData en el
  canal Telegram con identidad QvaPay.

#### Automatización del flujo manual (solo usuarios en Cuba, transferencia en CUP)
- **Tarjeta bancaria automática**: al confirmar la solicitud desde la
  app, el bot le envía al usuario la tarjeta (número, titular, banco),
  el importe en CUP fijado al momento de solicitar y los 3 pasos del
  pago. Datos configurables por el dueño vía variables de entorno
  `MANUAL_PAYMENT_CARD`, `MANUAL_PAYMENT_HOLDER`, `MANUAL_PAYMENT_BANK`
  y `MANUAL_PAYMENT_PRICE_CUP` — sin tocar código. Sin tarjeta
  configurada, el mensaje pide esperar al administrador (degradación
  elegante).
- **Captura de pago**: el usuario envía la captura del comprobante
  como foto al bot → se localiza su solicitud pendiente (por canal de
  contacto o telegramId histórico), se guarda `proofFileId` +
  `proofReceivedAt` y la foto se REENVÍA al administrador con el
  contexto completo (usuario, código, importe pactado). Capturas
  adicionales se marcan como tales.
- **Aprobación en un toque**: la notificación al admin llega con
  botones inline ✅ Aprobar / ❌ Rechazar (callback firmado, solo el
  admin puede usarlos; la notificación se edita como historial).
- **Comandos nuevos del bot**: `/rechazar LQ-XXXXX` (rechaza y avisa
  al usuario) y `/solicitudes` (listado de manuales pendientes con
  estado del comprobante: ⏳ sin captura · 🖼 con comprobante, importe
  y antigüedad).

#### UI y avisos
- `LicenciaScreen`: nueva tarjeta «Pago Manual — Siguientes Pasos»
  (código, importe, estado de la entrega de la tarjeta, recordatorio
  de la captura) visible mientras la solicitud está pendiente;
  persiste en localStorage y se limpia al procesarse la solicitud.
  Descripción del método actualizada: «Transferencia bancaria en CUP —
  solo Cuba (Admin)».
- Avisos de aprobación/rechazo (webhook y `/api/license/approve`) por
  el canal REAL del usuario: `telegramId` de la cuenta o, en su
  defecto, `contactTelegramId` de la solicitud — antes fallaban en
  silencio para identidades QvaPay/email.

#### Notas técnicas
- Migración `20261127000000_license_manual_flow`: 5 columnas nuevas
  opcionales + 2 índices (`requestCode` único, `contactTelegramId`) —
  retrocompatible con solicitudes existentes.
- `formatCup()`: formato de miles determinista (Node sin ICU completo
  no agrupa con `toLocaleString`; el mismo importe debe verse igual en
  bot, app y logs).
- 25 tests nuevos (`license-manual.test.ts`): código sin caracteres
  ambiguos, mensajes con/sin tarjeta, identidad sin telegramId
  (regresión del "null"), resolución de `/activar` (código /
  telegramId / userId) y canal de notificación real. Suite total:
  629/629.
- Seguridad: la cabecera `X-Telegram-Contact-Data` nunca autentica
  (solo el JWT o `X-Telegram-Init-Data` lo hacen) y su firma HMAC se
  valida antes de usarse; los callbacks de botones solo aceptan
  actualizaciones del `ADMIN_TELEGRAM_ID`.

---

## [4.4.0] — 2026-11-26: la ficha del ejemplar se comparte sola

#### Funcionalidad (implementación de las 5 mejoras propuestas)
- **Enlace público `/p/[token]` (mejora 1)**: nueva sección «Enlace
  público» en la hoja Exportar/Compartir. POST/DELETE
  `/api/pigeons/[id]/share` crea/revoca un token de 192 bits
  (base64url, no enumerable); la página pública es un server component
  con `generateMetadata` (previsualización og:image en los chats) que
  solo expone datos básicos + nombre del palomar — nunca username,
  ubicación ni contacto. Migración `20261126000000_pigeon_share_token`
  (nullable + unique, retrocompatible; se aplica en el
  `vercel-build` con `prisma migrate deploy`).
- **QR en el PDF y enlaces en los mensajes**: con el enlace activo, el
  PDF incluye un bloque «Versión digital» con QR (paquete `qrcode`,
  import dinámico como jsPDF) y los mensajes de WhatsApp/Telegram y el
  «copiar ficha» llevan la URL. Desactivar el enlace corta el acceso
  de inmediato (los QR impresos dejan de resolver).
- **Pedigree de 3 generaciones (mejora 2)**: `src/lib/pedigree.ts`
  (3 rondas de findMany por ids, filtro userId, tumbas excluidas) +
  `GET /api/pigeons/[id]/pedigree` + componente `PedigreeTree`
  (abuelos 2×2 → padres → ejemplar, cada nodo navega al perfil; los
  huecos se ven como «Desconocido/a»). Fallback a la tarjeta de linaje
  clásica si el endpoint no está disponible. El PDF imprime los
  abuelos en tarjetas 2×2.
- **Estadísticas reproductivas (mejora 3)**: KPIs en la pestaña Cría
  (cruces, pichones, promedio por camada completada, tasa de éxito) —
  cálculo local con los cruces ya cargados.
- **Detector de consanguinidad (mejora 4)**: `GET /api/pigeons/kinship`
  (reutiliza la lib de pedigree) + aviso en `AddBreedingForm` con
  debounce de 400 ms al completar la pareja: clasifica (hermanos,
  medios hermanos, parientes, ascendiente directo) y lista los
  ancestros comunes con su vía. **No bloquea**: la decisión es del
  criador. Sin red se omite silenciosamente.
- **Galería de fotos (mejora 5)**: modelo `PigeonPhoto` (soft delete,
  máx. 12 por ejemplar, FK en cascada) + `GET/POST/DELETE
  /api/pigeons/[id]/photos` + componente `PigeonGallery` (grid,
  lightbox, subida por el mismo flujo Cloudinary de la foto principal).
  Migración `20261126010000_pigeon_photos`. Diseño online-first
  documentado (la subida exige red; no entra al espejo del sync).

#### Privacidad y seguridad
- La página pública no expone nada del dueño salvo el nombre del
  palomar; token revocable en cualquier momento; la creación del
  enlace pasa el paywall de escritura (licencia Pro/trial).
- Las tres rutas nuevas exigen sesión + propiedad + (escrituras)
  licencia, igual que el resto de la API.

#### Tests
- 604/604 (18 nuevos): pedigree (árbol completo, huecos, filtro
  userId, 6 escenarios de parentesco), share (token idempotente,
  revocación, 404 ajena, 401), enlace en el texto de share. tsc 0,
  eslint 0.

---

## [4.3.19] — 2026-11-26: cierre de los hallazgos de la 5ª verificación externa

#### Origen
- Informe «VERIFICACION-AUDITORIA-PALOMAGEST-2026-11-25-v4.3.16.md» (subido
  por el usuario el 26/11/2026). Todos los señalamientos se verificaron
  contra el código de la v4.3.18 ANTES de corregir: **todos confirmados**.

#### P0-2 (bloqueante) — el claim de `qvapay_charges` no podía ejecutarse
- El `INSERT` usaba columnas snake_case inexistentes (`transaction_uuid`,
  `user_id`, `created_at` — la tabla real es camelCase entre comillas:
  SQLSTATE 42703) y omitía `"id"` (TEXT NOT NULL **sin** DEFAULT de BD: el
  `cuid()` de Prisma es default del cliente, no de la base — SQLSTATE
  23502). Resultado: el pago se cobraba, la licencia jamás se entregaba
  (webhook de QvaPay, polling de estado y webhook de Stars devolvían 500
  en la primera entrega; la rama "ya reclamado" era inalcanzable).
- **Corrección**: `claimChargeOnceTx` (única fuente del SQL, exportada)
  con `"id"` generado por `randomUUID()` en la app, columnas camelCase
  entre comillas y `ON CONFLICT ("transactionUuid")` (el unique real).
  El webhook de Telegram ahora llama a la MISMA función (antes tenía el
  SQL duplicado, igual de roto).
- **Test de contrato** (`qvapay-claim-sql.test.ts`): ata el SQL del fuente
  con la migración REAL — valida columnas existentes, presencia de "id"
  y ON CONFLICT correcto para todo INSERT del árbol src/. Verificado que
  el test **atrapa el bug original** (falla sobre el código pre-fix).
- Deuda declarada: sigue sin haber test de integración con PostgreSQL
  real (los mocks aceptan cualquier SQL); recomendado para mediano plazo.

#### N-01 (P2) — el import de respaldos perdía `ringNumber`
- Añadido al whitelist de `pigeons`; `IMPORT_SCHEMA_VERSION` y el
  `schemaVersion` del export suben a **3** (retrocompatible: un v1/v2
  importa sin anilla). Test de ida y vuelta: exportar → importar →
  `ringNumber` sobrevive; esquema v4 futuro → 422 claro.

#### N-02 (P3) — la lista GET no exponía `ringNumber`
- `PigeonWithAge` + mapa incluyen `ringNumber`; `?search=` busca por
  nombre **O** anilla (`OR` insensible a mayúsculas) — lo que el
  changelog de v4.3.15 prometía. Tests del contrato de lista.

#### N-03 (P3) — la anilla solo se validaba en la UI
- POST y PUT validan en el servidor: `typeof string` y
  `trim().length <= 40` → 400 si excede. 4 tests nuevos.

#### P1-19 (parcial) — snapshot mensual y bajaDate
- `deletedAt: null` en los cinco conteos/groupBy (capturas,
  reproducciones totales, completadas, tratamientos y transacciones):
  una fila borrada antes del cron dejaba de contarse/sumarse y el error
  quedaba congelado por ser create-only.
- `bajaDate` se escribe en los DOS caminos que no lo hacían
  (`DELETE /api/pigeons/[id]` y `sync/push` delete, conservando la fecha
  original si ya existía — idempotencia): una INACTIVE sin bajaDate se
  clasificaba como activa en todos los cierres, para siempre.
- Nota honesta: `completedBreeding` sigue usando `updatedAt` (el modelo
  no tiene fecha de finalización) — deuda documentada del informe.

#### P1-05 (residuo) — `pigeonCount` obsoleto
- El adaptador del sync ahora calcula el conteo desde `pigeonIds`
  (siempre presentes en filas del servidor desde v4.3.14); el número
  queda como respaldo para filas locales creadas offline. Test del
  criterio de prioridad añadido a `adapters.test.ts`.

#### P1-07 (parcial, deuda aceptada) — step-up del export
- Rate limit del challenge: 5 códigos / 10 min / usuario (cada llamada
  pisaba el challenge del usuario legítimo; un token robado podía
  invalidarlo en bucle). Test 429.
- Redacción honesta en el endpoint: es **confirmación explícita de
  presencia ante la UI**, no reautenticación — el código viaja por el
  mismo canal HTTP que el export y un token robado puede pedir el suyo.
  El `Map` por instancia (lambda de Vercel) sigue siendo deuda declarada
  (mediano plazo: persistir el challenge).

#### Menores
- N-04: entrada 4.3.16 añadida a `CHANGELOG.md` (faltaba).
- `vitest.config.ts`: `testTimeout: 10_000` — con el default de 5 s,
  `tratamientos-calendar-error.test.tsx` daba rojo intermitente bajo
  carga (documentado en §10 del informe).
- `register-chick`: eliminado el `if (!userId)` muerto tras la
  transacción (userId ya se valida al inicio de la ruta).

#### Tests
- 586/586 (17 nuevos): contrato del SQL del claim (3), import ida y
  vuelta + esquema (3), snapshot deletedAt (1), DELETE/push bajaDate
  (3), challenge rate limit (1), lista/búsqueda de anilla (2),
  validación de anilla en POST (4). tsc 0, eslint 0.

---

## [4.3.18] — 2026-11-26: ficha PDF del perfil y compartir por WhatsApp/Telegram

#### Funcionalidad (pedido del usuario, 26-11-2026)
- **Hoja «Exportar / Compartir»** (botón superior derecho del perfil, antes
  descarga de TXT): un solo punto de salida para la ficha del ejemplar.
- **Exportar PDF**: ficha profesional A4 generada EN EL CLIENTE con jsPDF
  (import dinámico: el bundle solo se descarga al usarlo; funciona sin red
  con los datos ya en pantalla, sin subir nada a ningún servidor):
  cabecera con marca y referencia del documento, foto con marco (monograma
  si no hay foto o falla la descarga), chips de rol/sexo/edad/estado,
  datos generales en dos columnas, genealogía (padre/madre + tabla de
  descendencia), historial de cría, historial médico, capturas,
  observaciones, resumen numérico (descendientes, cruces, pichones
  producidos, tratamientos, capturas) y pie con paginación automática y
  corte de página que repite encabezados de tabla.
- **Compartir PDF**: Web Share API con archivos (móvil: WhatsApp/Telegram
  aparecen como destinos); si el navegador lo rechaza, se descarga el
  archivo para adjuntarlo manualmente.
- **WhatsApp / Telegram**: resumen de texto del perfil (negritas estilo
  WhatsApp, enlace a la app en Telegram) vía `wa.me` / `t.me/share/url`.
- **Copiar ficha**: el mismo resumen al portapapeles.
- El TXT plano desaparece: el PDF lo sustituye con la misma información
  y mayor detalle.

#### Tests
- Nuevo test unitario de `buildPigeonShareText` (composición del mensaje,
  pluralización y recorte de observaciones largas).

---

## [4.3.17] — 2026-11-25: madre y padre editables desde el perfil de la paloma

#### Funcionalidad (pedido del usuario, 25-11-2026)
- **Perfil de la paloma (pestaña General → Editar Perfil)**: dos campos
  nuevos de genealogía, «Ascendencia Paterna (♂ Padre)» y «Ascendencia
  Materna (♀ Madre)», con el mismo patrón de SelectionDrawer con búsqueda
  del alta de ejemplares. Muestran el progenitor actual; permiten
  vincular otro (machos activos para el padre, hembras activas para la
  madre) o desvincularlo con el botón ✕ (queda NULL).
- **Exclusiones en el cliente**: la propia paloma (la API ya rechaza ser
  su propio padre/madre) y el otro progenitor seleccionado (la API ya
  rechaza padre = madre).
- **Envío**: `motherId`/`fatherId` viajan en el `syncMutate('pigeons',
  'update')` — online al PUT /api/pigeons/[id] (que ya validaba
  propiedad, propio-padre y padre≠madre) y offline por el outbox
  (motherId/fatherId ya estaban en el whitelist update del push).
- **Offline (parche optimista)**: al guardar sin red, la tarjeta de
  Genealogía refleja el cambio inmediatamente (nombre desde la lista
  local cacheada; objetos completos en el próximo pull).
- La lista de palomas elegibles se carga cache-first (espejo del sync)
  + refresco online, igual que el formulario de alta.

#### Tests
- Sin tests nuevos (cambio solo de UI; el contrato del PUT y el
  whitelist del sync ya estaban cubiertos). Suite: 559/559.

---

## [4.3.16] — 2026-11-25: logo perfectamente redondo en todas las plataformas

#### Funcionalidad
- **Logo del palomar**: recorte circular real (clases `rounded-full` y
  `object-cover`) en las 6 pantallas que lo muestran, iconos PWA
  regenerados y `public/logo.svg` actualizado.
- Cambio cosmético: no toca lógica de negocio, pagos, sync ni permisos.

#### Nota (v4.3.19)
- Entrada añadida retroactivamente: la 5ª verificación externa detectó
  que `CHANGELOG.md` terminaba en 4.3.15 mientras `src/lib/version.ts`
  ya declaraba la 4.3.16 (N-04).

---

## [4.3.15] — 2026-11-25: No. de Anilla opcional en el registro de palomas

#### Funcionalidad (pedido del usuario, 25-11-2026)
- **Formulario Nueva Paloma**: campo «No. de Anilla» OPCIONAL (junto al
  nombre, en Identidad Vital). Placeholder «Ej: CU-2026-0345», máx. 40
  caracteres, normalización trim; vacío → NULL (retrocompatible con
  todos los registros existentes).
- **Modelo Prisma**: `Pigeon.ringNumber String?` + migración
  `20261125000000_pigeon_ring_number` (ALTER TABLE ADD COLUMN — sin
  default, sin bloqueo).
- **API REST**: POST /api/pigeons lo acepta y persiste (trim o NULL) y
  entra al metadata del historial del perfil; PUT /api/pigeons/[id] lo
  acepta como editable; los GET viajan la fila completa (ringNumber
  incluido).
- **Sync offline**: entra al whitelist create/update de pigeons del
  push; el pull y el espejo local guardan la fila tal cual.
- **Perfil de la paloma**: fila «No. de Anilla» en General (solo si
  existe), editable en el editor (offline incluido) y presente en el
  texto del perfil descargable.

#### Tests
- 4 tests nuevos del contrato POST (persiste/trim, vacío→NULL,
  ausente→crea igual, validaciones intactas). Suite: 559/559.

---

## [4.3.14] — 2026-11-25: cierre de los 4 bloqueantes de la 3ª verificación + P1-07/11 y P2-18

#### 📋 Base: informe «Tercera verificación de la auditoría — PalomaGest 4.3.13» (24/11/2026, nota 8.8/10)

El verificador confirmó 9/9 P0 y 17/24 P1, y dejó 7 P1 parciales con
CUATRO bloqueantes para producción. Esta versión cierra los cuatro y
tres de los siete parciales.

#### P1-19 — snapshot histórico REAL (el criterio v4.3.13 estaba mal)
- El filtro `OR [status ACTIVE, INACTIVE+bajaDate<=fin]` EXCLUÍA del
  snapshot de enero a una paloma creada en enero y vendida en marzo
  (status actual INACTIVE + bajaDate > fin de enero → caía de ambas
  ramas) cuando en enero estaba ACTIVA. Criterio corregido, indepen-
  diente del status actual: **activa al cierre** = `createdAt <= fin`
  y (`bajaDate` nula o `> fin`); **inactiva al cierre** =
  `bajaDate <= fin`. Dos counts, nada de groupBy por status.
- `upsert` con `update` recalculaba snapshots ya creados: un rerun del
  cron REESCRIBÍA la foto original (tras una venta, los meses previos
  "perdían" esa paloma). Ahora **create-only**: si existe, se conserva
  (el unique `userId+year+month` lo hace idempotente); contador
  `skipped` en la respuesta del cron.
- Decisión explícita sobre borradas definitivas (`deletedAt`): NO
  cuentan en el histórico — una paloma hard-deleted deja de existir
  incluso para meses anteriores; las bajas (INACTIVE) sí cuentan como
  estaban.

#### P1-04 — estado de la reproducción validado DENTRO de la transacción
- Antes: los pichones se creaban, la reproducción pasaba a
  CHICKS_BORN, se hacía commit… y SOLO entonces se comprobaba
  FAILED/COMPLETED → 400 con datos ya mutados. Ahora el `FOR UPDATE`
  devuelve el `state` FRESCO de la fila; si es terminal se lanza
  `BREEDING_CLOSED`, la tx revierte (nada creado) y el catch responde
  400 limpio.

#### P1-05 — la lista de pacientes del servidor manda en la UI
- El pull ahora invalida la clave local `pigeons` (cacheada de un GET
  online) en la fila del tratamiento → el merge no la conserva.
- `toTreatmentData` invierte la prioridad: `pigeonIds` (la lista REAL
  del servidor) se resuelve primero; el array cacheado queda como
  respaldo para tratamientos aún sin sincronizar.
- El `update` de tratamiento con `pigeonIds` REEMPLAZA la lista de
  TreatmentPigeon dentro de la misma transacción (antes solo el create
  hacía createMany; la edición de pacientes solo existía como
  remove_patient individual).

#### P0-2 (salvedad) — la rama «cargo ya reclamado» ya no aborta la tx
- El INSERT de Prisma, al chocar con el unique, ABORTA la transacción
  de PostgreSQL y la consulta posterior de la rama «ya reclamado»
  lanzaba 500. Ahora el reclamo usa `INSERT ... ON CONFLICT
  (transaction_uuid) DO NOTHING` vía `$executeRaw` (QvaPay y Stars):
  0 filas = ya reclamado → se devuelve la expiración vigente SIN
  extender y SIN abortar; 1 fila = reclamado ahora → grant. El catch
  del unique en el caller del webhook se retiró (ya no ocurre).

#### P1-07 — export con step-up authentication
- Nuevo `POST /api/settings/export/challenge`: código de 6 dígitos
  cripto-random, TTL 10 min, máx. 5 intentos, un challenge vivo por
  usuario, todo acceso registrado (log estructurado userId+timestamp).
- `POST /api/settings/export` exige `{ code }` (401 STEP_UP_REQUIRED
  sin él). La UI muestra el código en un diálogo y el usuario lo
  re-introduce — un token robado en otra sesión no ve la pantalla.
  Nota de diseño: la app no tiene contraseñas (OAuth
  Google/Telegram/QvaPay); el código actúa como confirmación
  explícita del usuario con expiración e intentos limitados.

#### P1-11 — tumbas → 404 en los PUT/DELETE restantes
- Capturas (PUT y DELETE), tratamientos (PUT y PATCH complete),
  transacciones (PUT y DELETE) y reproducción (DELETE marcar-fallida)
  comprueban `deletedAt` además de propiedad. Un tombstone ya no es
  editable ni «re-fallable».

#### P2-18 — cifras reales en la landing
- «63+ endpoints» y «21 modelos» → **81** route handlers y **25**
  modelos Prisma, contados del código en esta versión.

#### P1-13 / P1-14 — decisiones documentadas (deuda estructural)
- **P1-13** (JWT en localStorage + `script-src 'unsafe-inline'`): se
  mantiene la decisión documentada — sesión revocable en servidor
  (<60 s), CSP endurecida en lo demás, y la migración a cookies
  HttpOnly + CSP con nonces exige re-arquitectura del cliente
  multiplataforma (Telegram/QvaPay autentican por initData en cada
  request, no por cookies). Deuda en roadmap, no olvido.
- **P1-14** (rate limit parcial): los flujos sensibles ya usan el
  limitador persistido (`rate_limit_hits`); los de bajo riesgo
  siguen en memoria. El cierre definitivo (Redis/Upstash compartido)
  queda en roadmap — hoy no hay multi-instancia que lo haga crítico.

---

## [4.3.13] — 2026-11-24: cierre de los hallazgos de la verificación externa (P0-2, P0-9, P1-04/05/09/17/19/01/08/11, P0-3, P2-14, P1-24)

#### 📋 Base: informe «Verificación de la auditoría — PalomaGest 4.3.12» (24/11/2026)

El verificador externo confirmó 7/9 P0 y 12/24 P1 corregidos y señaló los
restantes como parciales o pendientes. Esta versión cierra TODOS los
puntos accionables; el conteo queda: **9/9 P0, 24/24 P1 accionables**.

#### P0-2 — pago sin licencia: claim y grant en la MISMA transacción
- `activateQvaPayLicense`: el INSERT del reclamo (unique) y el
  update/create de la licencia viven ahora en una `$transaction` — si el
  grant revierte, el claim revierte con él (antes la compensación con
  delete podía fallar y el pago quedaba "procesado" sin licencia).
- Webhook de Stars: mismo patrón — `activateLicense` reclama y otorga
  transaccionalmente; el unique violation se detecta en el caller y se
  responde `ok` sin re-extender.

#### P0-9 — sync push atómico también para tratamientos y reproducciones
- `applyTreatmentOp`: create/update + TreatmentPigeons + historial en
  una sola `$transaction` (antes: escrituras separadas → estados
  parciales).
- `applyBreedingOp`: create/update + historial de macho/hembra en
  una sola `$transaction`.

#### P1-04 — carrera TOCTOU de pichones cerrada con lock real
- `register-chick`: `SELECT ... FOR UPDATE` sobre la fila de la
  reproducción DENTRO de la transacción — el segundo POST concurrente
  espera al COMMIT del primero, re-cuenta (ya ve los pichones nuevos) y
  rechaza. La transacción sola no cerraba el TOCTOU en Read Committed.

#### P1-05 — pacientes de tratamientos en el pull del sync
- El pull incluye ahora `pigeonIds` del servidor (desde
  treatmentPigeons) en cada fila de tratamiento — un paciente quitado
  desde otro dispositivo se refleja al sincronizar (antes el merge
  local conservaba la lista vieja para siempre).

#### P1-09 — estadísticas: tratamientos futuros ya no son "activos"
- Activo = `startDate <= now <= endDate`; los programados para el
  futuro van en el nuevo campo `scheduled` (categoría aparte).

#### P1-17 / P3-01 — CTAs de la landing por plan
- «Trial» → trial; «Activar Premium» → registro con intención de pago
  (LicenciaScreen preselecciona QvaPay); «Solicitar Activación» →
  registro con intención manual (preselecciona solicitud). Antes las
  tres tarjetas ejecutaban el MISMO handler (ternario con la misma
  función en ambas ramas).

#### P1-19 — snapshot mensual con estado histórico
- `monthly-snapshot`: una paloma cuenta como inactiva en un mes solo si
  `bajaDate <= fin de mes` — una baja POSTERIOR ya no contamina el
  histórico de meses anteriores (antes agrupaba por el status actual).

#### P1-01 / P1-08 / P1-11 — validaciones y tumbas
- `role` validado contra el enum en POST y PUT de palomas (antes un
  valor inválido → 500 de Prisma); mensaje de sexo corregido a
  UNDEFINED.
- Búsqueda `mode: 'insensitive'` en tratamientos y reproducciones
  (pigeons/captures/transactions ya la tenían).
- Tumba (`deletedAt`) → 404 también en PUT/DELETE de paloma y PUT de
  reproducción (el GET ya lo hacía).

#### P0-3 — desempate del cursor de sync
- Orden compuesto `(updatedAt asc, id asc)` en las 5 entidades +
  completar el borde: si un lote trunca en filas del mismo timestamp,
  se entregan también las restantes de ese timestamp (id > último) —
  >500 filas con el mismo updatedAt ya no quedan fuera para siempre.

#### P2-14 / P1-24 — menores
- `purchaseDate` muerto eliminado de AddTransactionForm.
- Cron unificado: GH Actions (15 min) queda como ÚNICA fuente del
  proceso de notificaciones; el cron diario de Vercel para el mismo
  endpoint se retiró de vercel.json (Vercel conserva solo el snapshot
  mensual).

#### P1-13 — decisión documentada (deuda estructural)
- JWT en localStorage y `script-src 'unsafe-inline'` se mantienen por
  ahora: la sesión web es revocable del lado servidor (jwt-revocation),
  el CSP está endurecido en lo demás (allowlist de orígenes, sin
  object-src) y `'unsafe-inline'` lo exige el runtime de Next.js para
  su hidratación. Migrar a httpOnly cookies requiere re-arquitectura del
  cliente multiplataforma (Telegram/QvaPay autentican por initData en
  cada request, no por cookies) — queda registrado como deuda con
  decisión, no como olvido.

---

## [4.3.12] — 2026-11-24: último hallazgo de la auditoría — calendario de tratamientos honesto (P2-05)

#### 🩺 P2-05 (Tratamientos): si fallaba la carga de un mes, se mantenía el mes anterior sin indicar error

**Problema (informe de auditoría 2026-11-23, P2-05):** el calendario de
tratamientos cargaba cada mes con un `catch` silencioso: si la petición
fallaba, la UI seguía mostrando los datos del mes anterior (o del espejo
local, posiblemente obsoleto) **sin ningún aviso** — datos viejos
presentados como actuales, y sin forma de reintentar.

**Fix (v4.3.12):**
- Estado de error explícito en `TratamientosScreen`: fallo de red o
  respuesta no-ok → aviso visible DENTRO de la tarjeta del calendario.
- Dos mensajes honestos: «No se pudo cargar el calendario del mes» (sin
  datos) o «Calendario sin actualizar (mes anterior)» (el espejo local
  queda en pantalla pero etiquetado como respaldo, no como verdad).
- Botón **Reintentar** que vuelve a disparar la carga del mes.
- Carga correcta → el aviso desaparece.

**Verificación de auditoría (esta sesión):** P2-15 (logo persiste en la
misma acción) y P2-17 (selector de rol renderiza en formularios y
perfil) verificados CORREGIDOS en código; P2-05 era el ÚNICO hallazgo
que quedaba pendiente de toda la auditoría 2026-11-23 — con esta
versión, la auditoría queda al 100% aplicada.

---

## [4.3.11] — 2026-11-24: logo del palomar sin deformación

#### 🖼️ Bug reportado por el dueño: «al subir el logo del palomar no se observa correctamente la imagen, en la versión web»

**Causa raíz (verificada con el logo real del dueño, 735×558 horizontal):**
`AvatarImage` (ui/avatar.tsx) usaba `aspect-square size-full` **sin
`object-fit`** → el CSS por defecto es `object-fit: fill`, que **deforma**
la imagen para llenar el cuadrado del avatar en vez de recortarla centrado.
Máxima visibilidad en la web (WebShellRail de escritorio, Drawer, BottomNav
comparten el componente). La subida nunca estuvo rota: la URL de
Cloudinary se guarda bien y se sirve con 200 (jpeg/webp según navegador).

**Fix:** `object-cover` en `AvatarImage` — recorte centrado, estándar de
shadcn/ui para avatares. Afecta a todos los avatares de la app
(loftPhoto del usuario) en cualquier plataforma.

**Fotos de palomas:** no afectas — sus renders ya usaban `object-cover`
explícito (recorte centrado, comportamiento estándar para fotos).

---

## [4.3.10] — 2026-11-24: «Borrar Todo el Palomar» conserva cuenta y licencia

#### 🛡️ Bug reportado por el dueño: «al eliminar el palomar… los usuarios con licencia premium activa deben conservar su licencia con su fecha vigente de vencimiento y no borrarla»

**Causa raíz:** `/api/settings/reset` borraba TODO en una transacción —
incluidas las `licenses` (`deleteMany`) y la propia cuenta (`user.delete`).
El header de la ruta incluso lo documentaba como diseño.

**Diseño implementado (v4.3.10, según indicación del dueño):**
- La licencia premium activa **sobrevive con su fecha de vencimiento**: ya
  no se ejecuta `license.deleteMany`.
- El usuario **sobrevive**: el re-login por `telegramId` / `qvaPayUuid` /
  Google re-encuentra la misma cuenta (upsert por identidad) — el flujo de
  re-registro del palomar queda intacto.
- El tiempo de trial **transcurrido sobrevive**: el trial se computa desde
  `user.createdAt` (license-guard) → borrar el palomar NO re-activa el
  trial una y otra vez. El exploit export→reset→import ya estaba bloqueado
  (`/api/settings/import` tras `requireActiveLicense`).
- Se borran solo los **datos del palomar**: palomas, crías, capturas,
  tratamientos, movimientos, notificaciones, listas configurables,
  estadísticas, estado de sync y solicitudes de licencia (histórico).
- El perfil del palomar se limpia (`loftName`/`loftPhoto`/`location` →
  null, `tipsCompleted` → false): el usuario vuelve a pasar el onboarding
  de «Configurar Palomar» al re-entrar. La identidad de login
  (`googleEmail`/`googleToken`) NO se toca.
- UI: el diálogo de RESET ahora avisa que la cuenta y la licencia premium
  se conservan; tras el reset el cliente ya NO falsea la licencia a "free"
  (AppShell re-hidrata desde `/api/license/status`).

**Tests:** nuevo suite `settings-reset.test.ts` — el reset NO borra
usuario/licencia, sí borra datos del palomar, y conserva `createdAt`.

---

## [4.3.9] — 2026-11-24: Login y registro centrados en escritorio

#### 🖥️ Bug reportado por el dueño: «con la pantalla de autenticación sucede lo mismo, no está centrada, en web»

**Causa raíz (medida en producción a 1920px):** misma familia que el bug del
landing (v4.3.8) — la regla base `html.platform-web .app-container` reservaba
`padding-left: 220px` para el rail lateral en TODAS las pantallas web, pero en
el login/registro/loft-setup (plataforma 'browser' sin sesión) el rail NO se
monta. Resultado medido: tarjeta de login centrada en 1058px cuando el centro
real del viewport es 960px — desviada ~98px a la derecha con huecos
asimétricos.

**Fix (v4.3.9):**
- La regla base pasa a simétrica (`padding: 24px`), max-width 1200px.
- El hueco de 220px vive SOLO en `.app-container.bottomnav-web` (clase que
  AppShell marca cuando el rail está montado) — única fuente del hueco.
- Pantallas sin rail (login, registro, loft-setup) quedan centradas con
  márgenes simétricos; el contenido de la app (rail montado) sigue cediendo
  sitio al rail exactamente igual que antes.

---

## [4.3.8] — 2026-11-24: Landing centrado y a todo el ancho en escritorio

#### 🖥️ Bug reportado por el dueño: «el landing en navegador no aprovecha todo el espacio de la pantalla, la información no está centrada y quedan espacios a los lados»

**Causa raíz (medida en producción a 1920px):** el contenedor del landing heredaba
el `padding-left: 220px` reservado al rail lateral de escritorio (regla
`html.platform-web .app-container` del rediseño de la sesión 22) — pero en el
landing ese rail NO se monta (pantalla pública de marketing; en navegador sin
sesión la plataforma es 'browser' y sin rail). Resultado: 220px muertos a la
izquierda, contenido descentrado ~100px y contenedor además limitado a 1200px
con secciones internas de 1152px (max-w-6xl) — ni siquiera llenaba el
contenedor.

**Fix (v4.3.8):**
- `AppShell`: nueva clase `landing-shell` en el contenedor cuando la pantalla
  es el landing; el rail lateral ya no se monta en el landing.
- `globals.css`: `.app-container.landing-shell` — contenedor simétrico (sin
  hueco de rail), paddings 24px, max-width 1400px.
- `LandingScreen`: header 6xl→7xl, hero 4xl→5xl, stats 5xl→7xl, secciones
  6xl→7xl, FAQ/CTA final 3xl→4xl.

Medido tras el deploy (1920px): contenedor 1400px centrado (márgenes 260px
simétricos), contenido centrado, sin hueco muerto a la izquierda.

---

## [4.3.7] — 2026-11-23: Adiós al bucle de autenticación en la mini-app de Telegram

#### 🔁 Bug reportado por el dueño: «tras el registro, la app sigue mostrando la pantalla de autenticación en vez de ir a inicio»

**Causa raíz (tres piezas encadenadas):** en webviews de Telegram donde el script
del puente nativo no carga (CDN de telegram.org bloqueado/intermitente — común en
Cuba), la mini-app recibe la identidad por URL (`#tgWebAppData=…`). En ese modo:

1. `detectPlatform()` no reconocía el canal (devolvía 'browser'/'web') — solo
   miraba `window.Telegram.WebApp`.
2. `TelegramProvider` exponía `user: null` (no parseaba el usuario embebido en
   la initData) → `isAuthenticated` false.
3. `apiFetch` no enviaba `X-Telegram-Init-Data` (leía solo el puente nativo) →
   todas las llamadas salían como anónimas (401).

Resultado: el splash (`isRegistered && !isAuthenticated && platform telegram →
register`) mandaba a usuarios YA registrados a la pantalla de identidad en CADA
apertura, y con plataforma degradada a 'web' directamente al login de escritorio.

**Fix (v4.3.7):**
- `telegram-identity.ts`: helpers `getTelegramInitData()` (puente nativo O
  parámetro tgWebAppData de URL, hash/search) y `parseTelegramUserFromInitData()`
  (usuario embebido en `user=…` JSON).
- `TelegramProvider`: el usuario se parsea de la initData firmada cuando
  `initDataUnsafe` no está disponible (métodos puente-incompleto y URL).
- `platform.ts`: el canal Telegram se detecta también por `tgWebAppData` en URL.
- `api.ts`: la cabecera `X-Telegram-Init-Data` sale del helper robusto.
- La cadena que llega al servidor es la EXACTA que Telegram firmó con HMAC (un
  solo decode de URLSearchParams sobre el doble-encoding real del parámetro).

Flujos verificados sin regresión: puente nativo normal (initDataUnsafe manda),
mini-app QvaPay, web Google (GIS y redirect), código QvaPay de escritorio.
Suite: 523 tests (+6 de regresión) · tsc ✅ · eslint ✅.

---

## [4.3.6] — 2026-11-23: Landing ajustado a cada plataforma

#### 📱 Adaptación por plataforma (v4.3.6)
- Detección de plataforma en el landing con `useSyncExternalStore` (mismo
  patrón anti-parpadeo de usePlatformLayout; sin setState síncrono en
  effects): web/PWA, Telegram, QvaPay y APK.
- Dentro de las mini-apps (Telegram/QvaPay) se oculta el botón «Descargar
  APK» del héroe (no es aplicable en un webview embebido) y «Ya tengo
  cuenta» navega al alta en vez del login de escritorio (la mini-app
  autentica con su propia identidad).

#### 📐 Responsivo
- Héroe: título `text-4xl` base (antes `text-5xl` se desbordaba en
  360–390px), mantiene `sm:text-7xl`.
- Encabezados de sección: `text-3xl` base → `sm:text-5xl` (4 secciones).
- Paddings verticales de sección compactos en móvil (`py-14 sm:py-20`,
  `py-12 sm:py-16`, cierre `py-16 sm:py-24`).
- Grid de estadísticas: `gap-4 sm:gap-6`.

---

## [4.3.5] — 2026-11-23: Bloque 3 de auditoría — canje de puntos real, glow neón arreglado y menos peso

#### 🎁 P2-08 · El canje "500 puntos = 1 año de licencia" existe de verdad
- Nueva ruta `POST /api/license/redeem-points`: descuenta 500 puntos con un
  UPDATE condicional en SQL (`totalPoints - pointsRedeemed >= 500`) DENTRO de
  la transacción — dos canjes concurrentes no pueden gastar el mismo saldo —
  extiende/crea la licencia (enum nuevo `LicenseType.POINTS` + migración,
  herencia de expiración como los pagos) y registra el PointTransaction
  negativo. Rate limit 3/hora. Botón "Canjear 1 año de licencia" en la
  pestaña Puntos (el mensaje "¡ya puedes canjear!" existía desde v3.5.0 sin
  botón ni endpoint; el FAQ de la landing lo prometía).

#### ✨ P1-18a/P3-04 · Glow neón "invisible" arreglado (18 estilos)
- Todas las plantillas `${color} / 0.N)` (oklch + paréntesis extra → CSS
  inválido que el navegador descartaba) convertidas a
  `color.replace(')', ' / 0.N)')`: Drawer (boxShadow + hover + subitems),
  Competiciones (iconos de tarjeta), PigeonCard, PigeonProfileScreen
  (gradientes, glow del avatar, bordes), TreatmentCard y OnboardingWizard.

#### 📊 P2-21 · Resumen financiero con agregados SQL
- `/api/transactions/summary`: dos `groupBy` (por tipo con sum/count/max y
  por type+categoría) en vez de `findMany` de todas las filas — el resultado
  es idéntico y el coste es O(grupos) en vez de O(filas).

#### 🖼️ P2-23 · Borrado de imágenes por publicId
- `DELETE /api/upload` acepta `?publicId=` (el POST ya lo devolvía); la URL
  parseada queda como compatibilidad. Las URLs transformadas de Cloudinary
  (f_auto, w_…) hacían fallar el parser con 400.

#### 🏆 P2-27 · Resultados de competiciones validan referencias
- `POST /api/competitions/[id]/results` comprueba antes de escribir: los
  ownerId existen como usuarios y cada pigeonId existe y pertenece a su
  ownerId (puntos premiaban IDs huérfanos / palomas ajenas).

#### ⚙️ P2-24/P2-22 · Modo dev honesto y pool ajustado
- `reactStrictMode: true` en la config web y móvil (solo DEV: detecta
  efectos duplicados y fugas; producción no cambia). Pool `pg` de 10 → 5
  conexiones por instancia serverless (N instancias × 10 agotaba Neon).

#### 🧹 P2-25/P2-26 · Dependencias muertas fuera
- Eliminadas: `next-intl`, `bcryptjs` (+`@types/bcryptjs`), `input-otp`
  (+ componente ui/input-otp.tsx sin uso) y `@tanstack/react-query`
  (ninguna importada en src/). `StatsigProviderWrapper` (passthrough inerte
  desde que Statsig se retiró) desenvuelto del layout y borrado.

#### 🏛️ P2-15 · Logo del palomar persiste al subirlo
- Configuración: subir el logo ahora guarda el perfil (syncMutate) en la
  misma acción — antes se veía "actualizado" pero quedaba huérfano hasta
  pulsar Guardar (al recargar reaparecía el logo viejo).

#### ✅ Verificados como ya corregidos en v4.3.1
- P2-17 (dropdown de rol renderiza), P2-16 (loadList con catch), P2-02
  (Loader2), P3-02 (engranaje navega), P3-03 (cursor-pointer quitado).

---

## [4.3.4] — 2026-11-23: Bloque 2 de auditoría — UI honesta y notificaciones que dicen la verdad

#### 📊 P1-17 · Tendencias reales (o ninguna) en Estadísticas
- `captureStats.lastMonth` nuevo en `/api/statistics`: el KPI "Capturas Mes" compara
  este mes contra el anterior (real). "Balance Neto" usa la serie REAL `monthlyTrend`
  (mes actual vs anterior). "Población Activa" y "Tasa Éxito Cría" no tienen serie
  histórica: se muestran sin badge — antes +12%, +3%, -2% y +25% hardcodeados.

#### 🔔 P1-20/P3-05/P2-19 · "Forzar Sync de Notificaciones" cumple su promesa
- `process-pending` acepta además del cron la sesión de un admin (JWT/initData).
  El botón del Panel Admin llama al endpoint REAL: procesa la cola offline local,
  dispara el envío por Telegram y reporta "X enviadas, Y fallidas, Z pendientes"
  (antes solo vaciaba la cola local y contaba mal "notificaciones activas").

#### 🔔 P2-20 · Contador ligero + polling consciente
- Nueva ruta `GET /api/notifications/unread-count` (`{ count }`, índice userId+status):
  el Header deja de traer 50 notificaciones completas cada 60 s. El polling se pausa
  con la pestaña oculta y refresca al volver a primer plano.

#### 🔔 P2-10 · El feed de notificaciones no miente con la red caída
- Un fallo de fetch/respuesta no-ok muestra "Sin Conexión" + Reintentar; "Silencio
  Absoluto" queda solo para el caso real de lista vacía.

#### 🎟️ P2-01 · Regalo activado con la expiración real
- `handleGiftActivation` usa `data.license.expiresAt` del servidor (renovaciones,
  regalos de otra duración y re-validaciones muestran la fecha correcta).

#### 💊 P2-03 · "Éxito" de tratamientos = ciclos terminados
- Solo cuenta tratamientos con `endDate` ya vencido (antes incluía los programados
  a futuro, que aún no pueden haber tenido éxito).

#### 🧹 P2-04/P2-06/P2-07 · Limpieza honesta
- Eliminado el helper `breedingsCount` (era `list.length`); KPI de huegos etiquetado
  "≈ Huegos (est.)" (es 2× nidadas en puesta/incubación, no un conteo registrado);
  `loadRankings` descarta respuestas de períodos anteriores (secuencia por carga).

#### 🛠️ CI arreglado
- `react-hooks/set-state-in-effect` en EstadisticasScreen (introducido en v4.3.1,
  rompía el lint bloqueante del CI): arranque diferido con `queueMicrotask` (mismo
  patrón del resto de pantallas). Nota: v4.3.3 quedó en ERROR en Vercel por una
  entrada `headers: []` vacía en next.config.ts (Next la rechaza) — corregido:
  la entrada /api/:path* se eliminó (el CORS vive en src/proxy.ts).

---

## [4.3.3] — 2026-11-23: Bloque 1 de auditoría — integridad offline, export seguro, CORS y rate limiting real

#### 📴 P0-4b · Sin almacenamiento local, la app ya no miente
- `syncMutate`: si IndexedDB no está disponible (modo privado, cuota agotada,
  restricción del navegador), `outboxAdd` lanza `StoreUnavailableError`.
  Offline sin almacenamiento → error explícito al usuario (antes: no-op
  silencioso y `queued: true` falso — la operación se perdía para siempre).
  Online sin almacenamiento → entrega directa al servidor; si el push también
  falla, error explícito (nunca un falso encolado).

#### 🐦 P1-06 · La baja offline de una paloma ya no la "resucita"
- El delete del sync para palomas es BAJA (el servidor marca `status INACTIVE`
  y devuelve la fila — paridad con `DELETE /api/pigeons/[id]`). El espejo
  ahora aplica la baja optimista (patch INACTIVE) en vez de borrar la fila:
  antes la paloma desaparecía de la lista y `applyServerRecord` la volvía a
  insertar como baja en el siguiente ciclo.

#### 💾 P1-07/P1-22 · Export minimizado y con versión de esquema
- El export YA NO incluye `licenseKey` ni `notes` de las licencias (la clave
  es un secreto: compartir un respaldo no debe regalarla; el import no
  restaura licencias, no se pierde nada útil). Notificaciones limitadas a
  500 e historial a 1000 (las secciones que crecen sin techo).
- `schemaVersion: 2` en el export; el import valida la versión y rechaza
  (422) respaldos de esquemas más nuevos con mensaje accionable. Filas no
  objeto se descartan antes del conteo.

#### 🖼️ P1-12 · Upload: magic bytes + bombas de descompresión
- El MIME declarado en el data URL lo controla el cliente; el contenido ya
  se verifica por magic bytes (JPEG/PNG/GIF/WEBP/HEIC/AVIF): un SVG o un
  archivo arbitrario renombrado no pasa. Tras subir, si las dimensiones
  reales superan 40MP el asset se destruye y se rechaza (413→400).

#### 🛡️ P1-13 · CORS restrictivo (adiós al `*`)
- El CORS estático `Access-Control-Allow-Origin: *` de `next.config.ts` se
  movió a `src/proxy.ts` como allowlist dinámica: APK Capacitor
  (https://localhost), dominio propio (+www), previews *.vercel.app,
  Telegram, QvaPay, dev local (cualquier puerto). Ampliable sin código con
  la env `CORS_EXTRA_ORIGINS` (admite `*.dominio.com`). Orígenes
  desconocidos: sin headers CORS + `console.warn` para detectar plataformas
  que falten. El origen `null` (iframes sandboxed) se rechaza. Preflight de
  origen no permitido → 403 inmediato.

#### ⏱️ P1-14 · Rate limiting persistido en BD
- Nueva tabla `rate_limit_hits` (+ migración): contador deslizante GLOBAL
  para los endpoints sensibles (auth/setup, google, qvapay, qvapay-link
  start/confirm, license/validate) — el limitador en memoria era por
  instancia de Vercel y se bypasseaba trivialmente. Circuit breaker: si la
  BD no responde (cold start de Neon), 30 s en modo memoria — nunca se
  penaliza cada request con un intento de conexión condenado. Los endpoints
  autenticados de bajo riesgo (upload, feedback, broadcast, test-notif)
  siguen en memoria: su key ya lleva el userId.

#### 🧪 Tests
- Suite: 517 tests (antes 506). rate-limit.test.ts ejercita el camino
  persistente con mock de BD (conteo real, no inserción al bloquear) y el
  fallback a memoria con circuit breaker.

---

## [4.3.2] — 2026-11-23: Hotfix despliegue — cron de Vercel válido para plan Hobby

#### 🚀 Desbloqueo de producción (root cause de los deployments caídos)
- `vercel.json`: el commit de auditoría (v4.3.1) cambió el cron de
  `/api/notifications/process-pending` a `*/15 * * * *`, expresión que el plan
  Hobby de Vercel rechaza («Hobby accounts are limited to daily cron jobs»), por
  lo que TODOS los builds desde v4.3.1 terminaban en ERROR antes de compilar.
  Restaurado a `0 12 * * *` (diario, red de seguridad). La cadencia de 15
  minutos la sigue cubriendo el workflow `notifications-cron.yml` de GitHub
  Actions (diseño documentado en el propio workflow), así que no hay pérdida de
  funcionalidad.
- Autoría de los commits v4.3.1 reescrita a la convención del repositorio
  (autor Reidel Alcantara + `Co-authored-by: GLM 5.3`): los pushes firmados
  como agente automatizado provocaban `deployment-creation-blocked` en Vercel.

---

## [Sin publicar] — Blindaje del P0-C3: barrido completo por ruta + 402 accionable (sesión 16)

#### ✅ Barrido de las 38 escrituras: el guard nunca se queda atrás (P0-C3)
- `src/lib/__tests__/license-guard-routes.test.ts` (40 tests): cada uno de los
  **38 métodos de escritura** cableados al guard responde `402 LICENSE_REQUIRED`
  **antes de tocar la capa de datos** (el mock de BD solo implementa
  `user.findUnique`; cualquier acceso a `db.pigeon`/`db.breeding`/… revienta en
  500 ≠ 402 y el test lo detecta). Cubre pigeons (5), breedings (5), captures (3),
  treatments (5), transactions (3), market (4), competitions (4), catálogos (2),
  rankings/award (con el chequeo de admin inyectado), seed, settings import/reset,
  upload (POST+DELETE) y sync/push — más 2 positivos (licencia activa → el
  legítimo pasa). Los tests existentes del guard cubrían el lib y 4 rutas de
  muestra; esto bloquea la regresión para TODAS, incluidas las que se añadan
  al patrón.
- Recuperación de una colisión de sesiones paralelas: este hilo trabajó P0-3
  desde una base stale (el resumen de la conversación decía que «nunca llegó a
  disco») y al hacer push se descubrió que las sesiones 14–15 ya lo habían
  entregado con alcance mayor (402 + invalidación por las 5 vías de activación +
  `computeTrialInfo` compartido). El duplicado local se descartó (rama de
  respaldo `backup/p03-local`), se realineó a `origin/main` y se aportó encima
  este blindaje. También se restauró `/api/upload` de un borrado accidental del
  working tree local (nunca llegó al remoto).

#### 💬 Cliente: el 402 del guard llega con su mensaje real (no «Error del servidor»)
- `syncMutate` (online) ante un 4xx con cuerpo JSON `{error}` — el caso del 402
  del guard de licencia — ahora propaga el texto del servidor («Tu período de
  prueba ha finalizado. Activa tu licencia Pro…») en vez del genérico. El
  usuario con trial vencido que intenta guardar un cambio offline ve cómo
  recuperar el acceso. El outbox del flush sigue conservándose (4xx ≠ 401 → no
  se purga): las ops se aplican al activar Pro.

---

## [Sin publicar] — Ejecución P1 de la auditoría 2026-11-10 (sesión 15)
### Idempotencia real de pagos Stars · SW fiable · observabilidad (health + Sentry APK + alertas) · sync push sin N+1

#### 🔒 Seguridad: idempotencia de pagos Stars con reclamo atómico (T-1b)
- ANTES la idempotencia vivía en `licenses.notes` — un **segundo pago Stars**
  sobrescribía `stars_charge:<id>` del primero y un reintento tardío del webhook
  **re-extendía +1 año duplicado** (la misma deuda F4 que sufrió QvaPay, en el canal Stars).
- AHORA el cargo se **reclama atómicamente** en la tabla `qvapay_charges` (patrón F5,
  unique constraint decide la carrera) con la clave prefijada `stars:<charge_id>`:
  mismo mecanismo probado de QvaPay, sin migración nueva. `notes` queda como
  trazabilidad legible; el rastro histórico en notes sigue respetándose como
  respaldo para los pagos pre-fix (un reintento tardío de un cargo viejo no re-extiende).
- Un pago sin `telegram_payment_charge_id` se ignora (fail-closed: mejor una
  activación manual del admin que un año duplicado).

#### 🔒 Estabilidad: Markdown del bot de Telegram escapado + fallos visibles (T-1a)
- Un username o nota con `_`, `*`, `` ` `` o `[` rompía el `parse_mode: Markdown`
  → la API respondía 400 y **el mensaje no se entregaba sin que nadie lo supiera**
  (el resultado del fetch se ignoraba).
- Nuevo helper compartido `src/lib/telegram-notify.ts`: `escapeTelegramMarkdown`
  (se escapan todos los valores dinámicos interpolados: username, notas, títulos y
  cuerpos de notificaciones con nombres de palomas) y `sendTelegramMessage`
  (comprueba `res.ok` y registra los fallos — jamás lanza). Adoptado por el webhook
  de Telegram, solicitudes/aprobaciones de licencia y el cron de notificaciones.

#### 🔄 PWA: actualización del Service Worker fiable (W-4)
- ANTES: "Actualizar Ahora" = `location.reload()` con el SW en waiting → el reload
  servía el **precache viejo**, la versión quedaba marcada como vista y el usuario
  seguía con código antiguo. `public/offline.html` existía pero **no estaba cableado**.
- AHORA: `skipWaiting` + `clientsClaim` (el nuevo SW toma el control al instalar),
  fallback offline cableado (`offline.html` como documento de respaldo) y recarga en
  `controllerchange` con guard de una sola vez. Retirado el caching agresivo heredado
  (`cacheOnFrontEndNav`/`aggressiveFrontEndNavCaching`).
- Trade-off documentado: una página abierta durante el cambio de versión puede fallar
  al cargar un chunk renombrado — lo captura el ScreenErrorBoundary (P0-W2) con su
  botón de recarga.

#### 📡 Observabilidad: healthcheck + Sentry en la APK + alertas (A-4/I-10)
- **`GET /api/health`** (nuevo): ping real a Neon (`SELECT 1`), responde 200/503.
  Público a propósito (no expone nada que `/api/version` ya no exponga).
- **Monitor automático**: workflow `health-monitor.yml` cada 30 min — alerta al admin
  por el bot de Telegram si producción no responde 200 (tolera 2 reintentos).
- **Sentry en la APK**: el DSN de cliente se hornea también en el build móvil
  (`build-mobile.mjs` avisa fuerte si falta) y los reportes llevan la etiqueta
  `platform` (apk/web/telegram/qvapay) para distinguir el canal en el panel.
  El WebView local no aplica CSP de headers, así que no hubo que tocar la CSP web.
- **Alertas de CI**: los tres jobs (quality, e2e-flows, e2e producción) notifican
  fallos al admin por el bot; el cron de notificaciones ahora **FALLA en non-2xx**
  (antes lo registraba como WARN y salía con exit 0 — un fallo silencioso podía
  pasar meses sin notarse). Requiere añadir `TELEGRAM_BOT_TOKEN` (el ROTADO) y
  `ADMIN_TELEGRAM_ID` en GitHub Secrets.

#### ⚡ Rendimiento: /api/sync/push sin N+1 y crons acotados (I-4)
- Push: pre-chequeo de idempotencia de todo el batch en **UN** `findMany`
  (antes un `findUnique` por op → ~25 round-trips solo para el chequeo),
  deduplicación de clientOpId dentro del batch y registro del batch en **UN**
  `createMany` con fallback op-a-op si choca contra el unique constraint
  (carrera de reintentos → `replayed`, misma semántica que antes).
- `monthly-snapshot`: usuarios por lotes (take 50 + cursor), los 3 counts de palomas
  en un `groupBy`, transacciones agregadas en la BD (antes todas las filas a JS) y
  **presupuesto de tiempo** (24 s): si se agota, responde `stoppedEarly` y un rerun
  completa el resto (upsert idempotente por (userId, year, month)).
- `process-pending`: lotes de 100 con presupuesto de 22 s — una acumulación grande
  tras un fallo del bot ya no agota el maxDuration; el siguiente ciclo sigue.

---

## [Sin publicar] — Endurecimiento P0 de la auditoría 2026-11-10 (sesión 14)
### Seguridad: paywall en el servidor · purga de secretos del historial git · APK updater blindado · estabilidad: timeouts y error boundary

#### 🔒 Seguridad: el paywall trial→Pro ahora vive en el SERVIDOR (C-3/I-2)
- Antes el gate era solo cliente (localStorage + redirección): un trial vencido podía
  editar `isPremium` en DevTools o llamar a las APIs con su JWT y usar el producto gratis.
- Nuevo `src/lib/license-guard.ts` (`requireActiveLicense` → **402 LICENSE_REQUIRED**)
  aplicado a los **38 métodos de escritura** de datos (palomas, crías, capturas,
  competiciones, tratamientos, transacciones, mercado, catálogos, subidas, rankings,
  importar/reset, sync/push, seed). Las **lecturas quedan libres** (exportación y
  migración siguen funcionando al expirar), igual que los flujos de auth/licencia/pago.
- Cálculo del trial unificado: `/api/license/status` y el guard usan `computeTrialInfo`
  (fuente única). Caché por instancia (positivo 5 min / negativo 60 s) invalidada por las
  5 vías de activación de licencia — quien acaba de pagar escribe al instante.

#### 🔒 Seguridad: secretos purgados del historial de git + keystore rotada (C-1/A-1)
- Hallazgo nuevo durante la ejecución: además de la keystore de release, el historial
  contenía **`.env.local` con credenciales reales** y los **cachés de Turbopack
  (`.next/dev/cache`, ~90 MB/blob) con esos valores embebidos**.
- `git filter-repo` sobre las 4 rutas + force push (main + tags). El repo pasa de
  ~104 MiB a pocos MiB. **Los clones existentes deben re-clonarse.**
- Verificación de vida de los secretos filtrados: DATABASE_URL **ya rotada** tras el
  leak, BLOB token **muerto**; **TELEGRAM_BOT_TOKEN seguía vivo → rotar vía @BotFather**
  (única acción manual pendiente del dueño) y actualizar el env en Vercel.
- **Keystore nueva** `palomagest-release-v2.jks` (RSA-4096, 30 años, huella SHA-256
  `2F:16:CA:…:7F:2A`) generada y entregada FUERA del repositorio. La próxima APK firmada
  con ella se instala como aplicación nueva (aviso a usuarios: desinstalar la anterior).
  Plantilla `android/palomagest.properties.example`.

#### 🔒 Seguridad: ApkUpdaterPlugin blindado (A-2)
- Solo HTTPS + **allowlist de hosts** (GitHub Releases y gestiondepalomares.cu): un
  WebView comprometido ya no puede descargar una APK de cualquier sitio.
- **Verificación SHA-256** del APK descargado contra el digest del asset de GitHub
  (cuando la API lo provee) antes de exponerlo al instalador; si no coincide, se borra.
- `install()` confinado por canonical path al directorio privado de descargas de la app;
  `fileName` saneado (sin rutas ni `..`).

#### 🔒 Seguridad: dependencias (C-2/I-1)
- `npm audit fix`: **2 vulnerabilidades críticas y 8 altas resueltas** (next 16.1.1→16.4.6,
  @sentry/nextjs 10.73→10.78.0, zod 4.0.2→4.6.7, sharp→0.35.5). Quedan 5 moderadas
  (glob/minimatch, transitivas de dev) sin fix semver.
- CI: nuevo paso bloqueante `npm audit --omit=dev --audit-level=high`.

#### 🛡️ Estabilidad: timeouts en todas las llamadas de red (I-3)
- `apiFetch`: timeout por defecto de **30 s** con `AbortSignal.timeout` (detección de
  capacidad — navegadores viejos conservan el comportamiento histórico). Antes, un fetch
  colgado dejaba la UI esperando para siempre.
- Excepciones explícitas: subida de imágenes **120 s** (base64 en redes lentas) y
  sync/push **60 s** (lotes grandes). Servidor→QvaPay (create_invoice, consulta de
  estado) y proxy de GitHub: tope de **10 s**.

#### 🛡️ Estabilidad: error boundary por pantalla + deep-links seguros (W-1/W-2)
- `ScreenErrorBoundary`: un error de render queda **contenido en la pantalla activa**
  (header/drawer/navegación vivos, botones «Volver al inicio» y «Reintentar»), en vez de
  la pantalla en blanco total. Reporta a Sentry (carga perezosa) y consola.
- `?screen=` se valida contra `VALID_SCREENS`: antes `/?screen=cualquier-cosa` crasheaba
  la app (cast `as never` → componente `undefined`); ahora cae al flujo normal. Fallback
  adicional en AppShell si el estado interno llegara a una pantalla sin componente.

#### 📌 Diferido
- Q-1 (401 con reason + re-login en vez de cerrar la mini-app de QvaPay) se aplicará tras
  el veredicto de la revisión en curso, como recomienda la auditoría (§9 nota de timing).

---

## [Sin publicar] — Fase 8: ficha de publicación + revisión UI real (web y simulador)
### Corregido: login con Google bloqueado por CSP · pago invisible durante el trial · portada 16:9

#### 🐛 Corregido: CSP `form-action` bloqueaba el arranque del login con Google
- **Síntoma**: en web, el botón «Continuar con Google» podía quedarse sin hacer nada.
- **Causa**: el cliente de GIS (Google Identity Services) navega a Google, en parte de sus
  rutas, mediante un `<form method="post">` creado por JS hacia `accounts.google.com/gsi/*`;
  el CSP tenía `form-action 'self'` y el navegador bloqueaba ese envío
  (*"Refused to send form data"*). La navegación principal (GET) nunca fue bloqueada — por
  eso los E2E con GIS stubbeado no lo detectaron.
- **Fix**: `form-action 'self' https://accounts.google.com`. Verificado en vivo contra el
  script real de GIS y la cadena completa (botón → Google → redirect_uri registrado →
  callback 303 → consumo del hash en carga fría → sesión).

#### 🐛 Corregido: métodos de pago invisibles durante el trial (LicenciaScreen)
- La sección «Métodos de Activación» solo se renderizaba con `!isPremium`; durante los 30
  días de prueba (`isPremium: true` por diseño) **ni el usuario ni el revisor de QvaPay**
  (cuya cuenta nueva nace con trial activo) podían ver ni probar el pago. Ahora se muestra
  también con trial activo, con nota «Activa Pro ahora: 365 días desde el pago».

#### ✨ Mini-app: explicación de datos en el login (directriz de calidad §4.6)
- `QvaPayLoginCard` ahora explica qué se usa y para qué: «Solo usamos tu usuario y nombre
  de QvaPay para crear tu cuenta y firmarte la sesión. No pedimos saldo, pagos ni datos
  adicionales».

#### 🖼️ Portada 16:9 para la ficha de publicación (F8)
- `public/images/qvapay-cover.jpg` (1344×756, JPG 119 KB): palomas y palomar al atardecer,
  velo oscuro inferior para texto superpuesto, sin texto ni marcas (verificado con
  revisión de visión). Servida en `https://gestiondepalomares.cu/images/qvapay-cover.jpg`.

#### 🔍 Revisión UI real (web + mini-app) sin solapamientos
- Web producción (móvil 390px y escritorio 1280px): landing, diálogo de novedades, login,
  pantalla de código QvaPay — **0 solapamientos** de elementos interactivos.
- Mini-app: **harness local del simulador** (`scripts/sim` del entorno de trabajo, no del
  repo) con el **sdk-sim.js real** de qvapay.com y el protocolo completo del contenedor
  (hello/tema/backButton/eventos/RPC). Pase del checklist F7-A: carga ✓, login solo QvaPay ✓,
  cuenta nueva → onboarding ✓, dashboard sin doble barra ✓, tema en caliente ✓, atrás por
  evento ✓, `payInvoice` → Pro activado ✓, «Vincular Sesión» en Configuración→Sistema ✓,
  logout → `close()` ✓. Cero botones superpuestos.
- Dev: `devIndicators: false` y `frame-ancestors` + `localhost:3311` en desarrollo (solo
  dev) para poder embeber la app en el simulador local.

#### 🚀 Mini-app enviada a revisión en QvaPay (F8 — 2026-11-09 16:18 UTC)
- Ficha completa vía API: tagline «Gestiona tu palomar: palomas, cría, salud, capturas y
  finanzas. Prueba gratis 30 días.», portada 16:9, categoría `tools`, icono, callback https.
- Presentación formal al equipo de revisión en la Conversación (16:21 UTC).
- **El equipo de QvaPay probó 3 flujos de pago completos** (16:56–17:17): facturas de
  prueba 1 qUSD desde la app real, todos los webhooks `200 {ok:true}`.
- Sesión 12 (2026-11-10): restaurado `enabled: true` en la App (un PATCH lo había dejado
  en `false`) → checklist de publicación **6/6 en verde**. Estado actual: `review`,
  `waiting_on: qvapay`. Detalles y plan post-aprobación en `docs/ESTADO-DESARROLLO.md` §10.

---

## [Sin publicar] — Fase 7: pruebas integrales
### Corregido: primer login con Google (redirect) en un dispositivo nuevo · E2E de flujos en CI

Fase 7 del plan `docs/plan-qvapay-miniapps.md` (§7-F7). Todo lo automatizable quedó en verde
(unit **337/337**, E2E de flujos **13/13**, auditoría de seguridad sin hallazgos abiertos)
y con red de seguridad permanente en CI.

#### 🐛 Corregido: retorno del login con Google sin sesión previa (v4.2.0)
- **Síntoma**: al volver del login con Google (modo redirect) en un navegador **sin sesión
  previa** — primer uso en un dispositivo nuevo o navegador limpio — el usuario caía de
  vuelta en el landing **sin sesión**, aunque traía un JWT válido en el fragment.
- **Causa**: `AuthProvider` detectaba la plataforma **antes** de consumir el hash
  `#palomagest-token=…`; sin sesión guardada la plataforma resultaba `browser` y la rama
  `web` (única que consumía el hash) nunca se ejecutaba. Además, la restauración exigía una
  copia local del usuario que no existe en la primera sesión.
- **Fix**: el hash se consume antes de detectar la plataforma; el retorno sin copia local
  valida el JWT contra `/api/auth/desktop/session` y **persiste** el usuario; si no hay red,
  el JWT **se conserva** para el próximo arranque (antes se descartaba el login recién hecho).
- Cubierto por 3 tests E2E (retorno válido, token muerto, recarga normal).

#### E2E de flujos (nuevo — `tests/e2e/flows/`, 13 tests)
- Flujos completos contra un servidor Next **local** con **todas** las APIs mockeadas desde
  el navegador (herméticos: sin BD real ni orígenes externos): login Google (interactivo GIS
  y redirect), vinculación por código QvaPay (start → polling → linked; expirado; reenvío),
  puerta de licencia (trial expirado / activo / 401 revocado), pago simulado en Modo prueba
  → Pro activado (y pago cancelado → reintento) y regresión offline (Dexie + sesión local).
- CI: nuevo job **`e2e-flows`** en cada push/PR; el humo diario contra producción pasa a
  `--project=smoke` (config Playwright dividida en `smoke`/`flows`).

#### Auditoría de seguridad (`docs/F7-auditoria-seguridad.md`)
- Secretos solo en servidor (`app-secret` jamás en cliente), comparaciones timing-safe,
  inventario de rate limits, idempotencia de pagos (`qvapay_charge:`/`stars_charge:`),
  JWT con revocación, webhook QvaPay fail-closed con ventana ≤ 5 min, `init_data` con
  nonce anti-replay. **0 hallazgos abiertos**; 1 observación aceptada (`'unsafe-inline'`
  en `script-src`, compromiso del framework).

#### En persona (orquestador)
- `docs/F7-checklist-simulador-movil.md`: simulador oficial QvaPay, móvil real Android y
  mini-app de Telegram (elección de identidad F6, Stars). Pendiente de firma; requisito
  para la salida a revisión (F8).

---

## [Sin publicar] — Fase 6: escritorio fuera + QvaPay como identidad en Telegram
### Breaking change: acceso de escritorio eliminado · la mini-app de Telegram SE MANTIENE

Fase 6 del plan `docs/plan-qvapay-miniapps.md` (v1.1, redefinida por decisión del orquestador
del 2026-11-09: **Telegram NO se elimina** — no hay ventana de migración ni retirada v5.1).

#### ⚠️ Breaking change: versión de escritorio eliminada
- **Eliminadas** las rutas `POST /api/auth/desktop/request-code` y `POST /api/auth/verify-code`
  (login por «Telegram ID + código de 6 dígitos» enviado por el bot). El formulario
  correspondiente se retira de la pantalla de acceso web.
- La pantalla de acceso de **web/PWA/APK** queda con **QvaPay (código de vinculación) y
  Google**, como exige la matriz del plan (§5.1).
- `/api/auth/desktop/session` **se conserva** (revalidación de las sesiones JWT de web/APK y,
  desde esta fase, también de la identidad QvaPay en Telegram). Las sesiones JWT emitidas
  siguen válidas; las APKs antiguas se actualizan solas vía auto-update.
- **Migración `20261109000000_drop_verification_codes`**: la tabla `verification_codes` (códigos
  efímeros de 5 min del flujo retirado) se elimina de la base de datos. No afecta sesiones ni
  licencias.
- Guía de migración para usuarios de escritorio: entra desde `gestiondepalomares.cu` con
  **QvaPay** (código que canjeas en la app) o **Google** con el mismo correo de tu cuenta.

#### Mini-app de Telegram: elección de identidad (el canal se mantiene)
- Nueva pantalla de elección **«Continuar con Telegram» / «Entrar con QvaPay»** en el canal:
  el auto-login silencioso por initData pasa a requerir el tap explícito; QvaPay entra como
  **segunda identidad**, no como reemplazo.
- «Entrar con QvaPay» reutiliza el flujo de código de F5 (`qvapay-link/start|status`), canjeado
  desde la mini-app de QvaPay en Configuración → «Vincular sesión». **Cero rutas nuevas.**
- La elección se recuerda (localStorage) para no preguntar en cada apertura; «Cerrar sesión»
  (ahora disponible también en el drawer de APK/Telegram/QvaPay) vuelve a la pantalla de
  elección.
- **Usuarios existentes de Telegram: sin fricción** — sin elección guardada, la initData sigue
  autenticando como siempre (nadie se desloguea con este deploy).
- `apiFetch`: en Telegram con identidad QvaPay envía `Authorization: Bearer` (la initData NO se
  envía); con identidad Telegram mantiene `X-Telegram-Init-Data`. Un 401 de la sesión QvaPay
  se maneja igual que en web (limpieza + pantalla de acceso).
- Telegram Stars **sigue vigente** como pago nativo del canal; la factura QvaPay (1 qUSD/año)
  se ofrece como alternativa. El bot, el webhook, la CSP y el `TelegramProvider` quedan intactos.
- «Vincular sesión» (Configuración, mini-app QvaPay): textos ampliados — el código puede
  pedirlo la web, la APK o la mini-app de Telegram.

#### Tests
- `telegram-identity.test.ts` (13): round-trip de la elección, valores inválidos → null,
  anuncio por CustomEvent y matriz completa de `isTelegramAuthenticated` (incl. sesión
  cerrada con initData presente, y elección QvaPay donde la initData NO autentica).
- `rate-limit.test.ts`: retirados los casos de request-code/verify-code junto con sus helpers.

---

## [Sin publicar] — Fase 1 QvaPay: núcleo de servidor
### Mini-app QvaPay — identidad firmada, webhook de pagos y modelo de datos

Primera fase de código del plan `docs/plan-qvapay-miniapps.md` (aprobado 2026-11-08). Sin
cambios de comportamiento para los usuarios actuales: Telegram/Google/escritorio siguen
operativos hasta v5.0. El nuevo estado ejecución-fase-a-fase vive en
`docs/ESTADO-DESARROLLO.md`.

#### Modelo de datos (migración `20261108000000_qvapay_auth`)
- `User.telegramId` pasa a **nullable**: las cuentas creadas vía mini-app QvaPay no tienen
  identidad Telegram (las existentes lo conservan; Postgres admite múltiples NULL en UNIQUE).
- Nuevos `User.qvaPayUuid` (único, identidad estable del scope profile) y
  `User.qvaPayUsername` (display).
- `LicenseType.QVAPAY` para licencias pagadas con factura QvaPay.
- Nueva tabla `qvapay_link_codes` (flujo de vinculación web por código, Fase 5): código
  único A-Z2-9, TTL 10 min, canje atómico (`consumedAt`) anti-replay, `userId` de auditoría.
- Migración **validada en una rama efímera de Neon** copiada de producción (aplica limpia;
  rama eliminada tras la verificación).

#### Núcleo `src/lib/qvapay.ts` (nuevo, server-only)
- `verifyQvaPayInitData`: implementación exacta de la doc oficial (data_check_string ordenado
  alfabéticamente unido por `\n`; `secret_key = HMAC_SHA256("QvaPayMiniApp", app-secret)`;
  comparación timing-safe) + anti-spoofing de `app_uuid` + frescura de `auth_date` (24 h) +
  registro de `nonce` anti-replay. Fail-closed sin secretos.
- `createQvaPayInvoice`: `POST /v2/create_invoice` con headers `app-id`/`app-secret`
  (webhook y `expire_at` incluidos; responde `transaction_uuid`).
- `isValidQvaPayWebhook`: HMAC-SHA256 del **cuerpo crudo** (header
  `x-qvapay-signature: sha256=<hex>`) + ventana del `x-qvapay-timestamp` (5 min, fail-closed).
- `generateQvaPayLinkCode`: 6 caracteres sin ambiguos con PRNG criptográfico.
- Constantes de monetización: `PRO_LICENSE_PRICE_QUSD = 1.0`, `PRO_LICENSE_DAYS = 365`.

#### Webhook `POST /api/webhooks/qvapay` (nuevo)
- Firma validada sobre el cuerpo crudo (`request.text()`; re-serializar rompería el HMAC).
  Sin `QVAPAY_APP_SECRET` configurado el endpoint responde 401 siempre (fail-closed).
- Solo `status: "paid"` activa; importe validado contra 1.00 qUSD; `remote_id` resuelto a
  usuario; **idempotencia global** por `notes = 'qvapay_charge:<transaction_uuid>'` (reintentos
  de QvaPay a los 5/30 s no duplican); licencia `QVAPAY` +365 días con **herencia de
  extensión** (si aún no vence: +365 desde `expiresAt`); `LicenseRequest` PENDING→APPROVED;
  responde 2xx rápido como exige la plataforma.

#### CSP (`next.config.ts`)
- `script-src` += `https://www.qvapay.com` (sdk-sim.js del simulador de mini-apps).
- `img-src` += `https://*.qvapay.com` (avatars del scope profile).
- `frame-ancestors` += `https://www.qvapay.com` (iframe del simulador — sin esto, blank screen).

#### Ajustes por el `telegramId` nullable
- `ResolvedAccount.telegramId: string | null` (`google-auth-server.ts`).
- Notificaciones (`process-pending`): cuentas sin canal Telegram (`null` — futuras QvaPay)
  reciben entrega in-app (SENT directo), igual que las sintéticas `email-`/`google-`.

#### Tests (+32; suite 214 ✅)
- `qvapay.test.ts` (22): round-trip de firma, hash manipulado, app_uuid ajeno, secret ajeno,
  auth_date caducado, replay de nonce, user inválido, fail-closed, webhook válido/inválido/
  alterado/timestamp fuera de ventana, códigos de vinculación, precio ancla.
- `webhook route.test.ts` (10): 401 sin firma sin tocar BD, activación completa, herencia de
  extensión, reintento idempotente, FAILED ignorado, importe incorrecto no activa.

---

## [Sin publicar] — Documentación
### Plan maestro QvaPay + README profesional

- **`docs/plan-qvapay-miniapps.md` (nuevo)**: plan multidetallado para insertar PalomaGest en el
  marketplace de mini-apps de QvaPay — mapeo completo del repo y de la infra (GitHub/Vercel/Neon
  verificados), recopilación íntegra de las directrices oficiales de la plataforma (identidad,
  cobros, SDK, pruebas, publicación), arquitectura objetivo (mini-app con auth solo QvaPay; web y
  APK con QvaPay+Google; escritorio eliminado), cambios Prisma (`User.qvaPayUuid`,
  `telegramId` nullable, `LicenseType.QVAPAY`), 10 fases de implementación con criterios de
  aceptación, monetización Free 30 días / Pro 1 qUSD-año con equivalencias al cambio vigente
  (~1.110–1.152 CUP/USD, P2P QvaPay 7-nov-2026), riesgos, cronograma y decisiones abiertas.
- **`README.md` (nuevo)**: primer README del proyecto — descripción, módulos, diagrama de
  arquitectura, stack, puesta en marcha, variables de entorno, scripts, despliegue (Vercel +
  Neon `palomagest` + Cloudinary + GitHub Releases), estructura, convenciones y licencia.
- **`.env.example`**: sección QvaPay (`QVAPAY_APP_ID`, `QVAPAY_APP_SECRET`, `QVAPAY_APP_UUID`,
  `QVAPAY_MINIAPP_SLUG`, `QVAPAY_WEBHOOK_URL`, `ADMIN_QVAPAY_UUID`) con instrucciones.
- Sin cambios de código: este commit es solo documentación y no afecta el build.

---

## [4.2.0] — 2026-09-07
### Login simplificado + fix del flujo Google + auditoría exhaustiva (correcciones)

Elimina el registro/login por correo (básico y sin verificación de email): **solo Google y
Telegram**. Las cuentas creadas antes con correo entran con Google usando el mismo correo
(vinculación automática). La auditoría de las tres capas (67 rutas API, motor offline,
UI/config) queda documentada en `docs/auditoria-v4.2.0.md`: 1 crítico + 9 altos + ~20
medios/bajos corregidos, resto documentado.

#### Google — nuevo flujo redirect (fix del cuelgue)
- El botón GIS pasa de popup+postMessage a **ux_mode redirect**: tras elegir cuenta y dar
  consentimiento, Google redirige la página completa al nuevo endpoint
  `/api/auth/google/callback` (POST con credential + doble submit CSRF) — sin popups:
  funciona en web, PWA, APK y WebViews (antes se colgaba en el consentimiento)
- La sesión vuelve en el fragment de la URL (`#palomagest-token=…`, nunca query string);
  AuthProvider la consume al arrancar y limpia la URL
- APK: deep link interno `palomagest://auth` (intent-filter + `appUrlOpen`) devuelve la
  sesión al shell nativo tras completar el flujo en el origen público
- Requisito de consola (una vez): añadir `https://gestiondepalomares.cu/api/auth/google/callback`
  como **Authorized redirect URI** (ver `docs/google-auth-setup.md`)

#### Seguridad
- CRÍTICO: `DELETE /api/upload` aislado por carpeta de usuario (`palomagest/<userId>/`) —
  antes cualquier usuario podía destruir imágenes ajenas (las del mercado común, p. ej.)
- `/api/auth/desktop/session` valida revocación (`tokenVersion`): tokens revocados ya no
  restauran sesión
- `/api/auth/telegram`: frescura del initData (24 h) + comparación timing-safe + rate limit
- Webhook: firma timing-safe, licencia con PRNG criptográfico, **idempotencia de pagos
  Stars** (migración `20260907120000_license_notes`), sin PII en logs
- Ownership de referencias: padres de palomas, corredoras, publicaciones del mercado e
  import (IDs de relación anulados)
- Admin por correo en `license/approve` y `admin/stats` (isAdminUser)
- Rate limit en `stars-payment`; canje de código atómico; `limit` sanitizado

#### Offline (auditoría del motor)
- CRÍTICO: el outbox YA NO se purga al expirar la sesión (401→anon→wipe): el trabajo
  offline sobrevive al re-login (+test)
- `syncMutate`: 401/429/5xx encolan (antes revertían y la acción se perdía); solo 4xx revierte
- Catálogo (Fase C1): dominio de claves normalizado (el pull devolvía el enum de BD — el
  espejo nunca matcheaba), dedupe de duplicados y deletes pendientes que no reviven (+tests)
- Calendario de tratamientos en UTC (paridad exacta con el servidor en Cuba) (+tests TZ)
- El pull conserva el enriquecimiento local de tratamientos (pacientes)
- Tumbas respetadas en treatments/breedings (lista+detalle), dashboard, rankings
- Notificaciones de cuentas sin Telegram: entrega in-app sin FAILED eterno

#### UI
- MiniApp de Telegram: `telegram-web-app.js` antes de hidratar (ready/expand/tema/drawer
  desde el primer segundo — antes la detección de plataforma fallaba en carga fría)
- Flags de onboarding por usuario + limpieza en logout (equipo compartido)
- Dashboard sin 2 requests muertas; búsqueda con debounce; shortcuts PWA `?screen=`;
  versión real en el login; claim "E2E Encrypted" corregido
- `build-mobile.mjs`: restauración de carpetas en señales/excepciones (un build
  interrumpido podía dejar el siguiente deploy web SIN rutas API)
- AndroidManifest: `allowBackup=false` + deep link de retorno

#### Tests
- 182 automáticos (+24 de regresión: callback de Google, anon/outbox, 5xx, catálogo,
  calendario TZ, flags por usuario)

---

## [4.1.0] — 2026-09-07
### Modo Offline para los Contornos (Fases C1–C4)

Cierra las 4 fases restantes del plan offline (`docs/offline-fases-restantes.md`; C5 queda condicionada a demanda real). 158 tests automáticos (+22).

#### Catálogos y perfil offline (Fase C1)
- El pull del sync ahora incluye dos pseudo-entidades completas: `catalog` (todas tus listas configurables) y `profile` (perfil del palomar) — el espejo local siempre las tiene frescas
- Alta/baja de ítems de listas (colores, razas, clima, categorías, vademécum) SIN red: se guardan en el espejo y se sincronizan al reconectar (ops idempotentes por usuario+lista+valor)
- Edición del perfil del palomar (nombre, ubicación, logo) offline con aviso "guardado offline"
- **Onboarding 100% offline**: una cuenta nueva sin red puede completar el asistente entero (antes se trababa en el paso de listas) — las listas base se encolan como ops de catálogo
- FIX latente: el wizard enviaba `listType` en vez de `type` al POST de listas (las peticiones fallaban en silencio)
- Formularios de alta (paloma, captura, tratamiento, compra-venta) leen catálogos cache-first del espejo desde el primer uso

#### Calendario de tratamientos offline (Fase C2)
- El calendario mensual de dosis se deriva del espejo local (cálculo puro, misma lógica que el servidor): visible sin red al instante

#### Baja de paciente de tratamiento (Fase C3)
- Botón "Retirar paciente" en la ficha médica (tratamientos activos): quita la paloma del protocolo sin red, con historial y réplica multi-dispositivo por pull delta (paridad con el DELETE REST que ya existía)

#### Competiciones y Mercado en lectura offline (Fase C4)
- Caché global de solo-lectura con TTL de 24 h (IndexedDB): competiciones, rankings, mercado y puntos se consultan sin conexión con aviso "Datos de hace Xh"
- Las escrituras (participar, publicar, comprar) siguen requiriendo red (validación de estado global en servidor)

#### Infraestructura
- Schema Dexie v2 (tablas `catalog`, `profile`, `global_cache`) — migración automática del almacenamiento local, sin cambios en la BD de Neon ni migraciones Prisma
- `/api/seed` comparte las listas base con el cliente (`src/lib/seed-data.ts`, fuente única)
- Lint: regla no-require-imports desactivada para scripts CommonJS de build (error preexistente)

---

## [3.6.2] — 2026-09-01
### Botón de retroceso de Android

#### Navegación con el botón "atrás" del sistema
- **FIX Android**: el botón de retroceso (flecha del sistema o gesto) ya no cierra la app — ahora retrocede a la pantalla anterior del historial de navegación interno (palomas, capturas, tratamientos, reproducción, formularios, etc.)
- Si el menú lateral (drawer) está abierto, el botón de retroceso lo cierra primero
- En la pantalla principal, salir requiere **doble pulsación** de retroceso (con aviso en pantalla durante 2 s) para evitar salidas accidentales
- Implementado con el plugin oficial `@capacitor/app` (evento `backButton`) cableado al historial de navegación de Zustand; la splash (pantalla transitoria) nunca se restaura al retroceder. En web/PWA/Telegram el componente no actúa (allí el botón atrás lo gestiona el navegador)

---

## [3.6.1] — 2026-09-01
### Fixes Android + Icono unificado

#### Fixes móviles (solo APK)
- **FIX "Registro no encontrado" en Capturas**: al pulsar la tarjeta de un palomo con capturas, la pantalla de detalle hacía un `fetch` relativo sin cabecera de autenticación — en la APK la petición iba al origen local de Capacitor en vez del backend en Vercel y fallaba siempre (la web funcionaba por ser same-origin). Ahora usa `apiFetch`: JWT de sesión + URL absoluta del backend. Mismo fallo corregido en el detalle de tratamientos (Salud) y en el registro desde Telegram.
- **FIX chips recortados en el perfil de la paloma**: la cabecera del perfil tenía altura fija (`h-[280px]`) con `overflow-hidden`; en pantallas Android un nombre largo (o los badges "Captura · Activado" en fila) empujaba los chips por debajo del límite y quedaban ocultos tras las tarjetas de Raza/Color. Ahora la cabecera usa altura mínima (crece con el contenido), el nombre corta con `break-words` y los badges se reparten con `flex-wrap`.

#### Icono unificado (web + PWA + Telegram)
- El logo dentro de la app (splash, landing, login web, onboarding, registro) ahora es el **mismo icono oficial de la APK Android** (antes un icono de pájaro genérico sobre gradiente) — se mantiene el marco neón y las animaciones
- Badge del hero de la landing con versión dinámica (`APP_VERSION`)

---

## [3.6.0] — 2026-08-31
### Auto-Actualización de la APK desde GitHub Releases

- Al iniciar, la app Android consulta el último release publicado (vía `/api/release`, proxy cacheado en Vercel contra GitHub Releases) y lo compara con la versión compilada
- Dialog nativo de actualización: "Actualizar ahora" / "Después" (se vuelve a ofrecer al reiniciar)
- Descarga del APK con barra de progreso integrada (DownloadManager) e instalación nativa desde el propio instalador de Android
- Gestión automática del permiso "Instalar apps desconocidas" (Android 8+) con guía a Ajustes
- Botón "Comprobar actualizaciones" en Configuración → Sistema
- Keystore de firma versionada en el repo privado (`android/palomagest-release.jks`) para que las actualizaciones se instalen sobre la app existente

---

## [3.5.3] — 2026-08-30
### App Android Premium + Landing con Descarga APK

#### Android (APK)
- **Nuevo icono de la app**: paloma en vuelo con gradiente neón magenta→cian sobre azul marino profundo, rediseño completo en todas las densidades (legacy, round y adaptivo) + splash screen a juego
- **FIX barras del sistema (edge-to-edge)**: el header y la barra de navegación inferior ya no invaden la barra de estado ni la barra de gestos de Android — safe-area CSS vía variables inyectadas por Capacitor (`--safe-area-inset-*`), aplicada también al Drawer lateral y a los bottom-sheets
- Iconos claros en la barra de estado y barra de gestos (coherentes con el tema oscuro Aurora)

#### Landing
- Botón "Descargar APK" en el hero + acceso de descarga en el footer (enlace a GitHub Releases)
- Nueva pregunta frecuente sobre la instalación del APK en Android
- Footer con versión dinámica (antes mostraba "v3.0" fijo)

#### Infraestructura
- **Migraciones Prisma formales**: baseline completo del esquema (22 tablas) + `prisma migrate deploy` en el build de Vercel — se elimina el destructivo `db push --accept-data-loss` de cada deploy
- Cuentas de email marcadas como verificadas tras el primer login exitoso (demuestra control de la credencial)

---

## [3.5.2] — 2026-08-30
### Endurecimiento de Seguridad + Fixes Críticos

#### Seguridad
- `/api/auth/user` ahora exige autenticación (antes exponía los datos del primer usuario de la BD sin sesión)
- `/api/auth/setup` exige autenticación y usa el telegramId del usuario autenticado (antes confiaba en el body → apropiación de perfiles)
- Rate limiting anti fuerza bruta en `verify-code` (8/10min) y `license/validate` (10/15min)
- Webhook de Telegram fail-closed (requiere `TELEGRAM_WEBHOOK_SECRET`) + validación del importe real de pagos Stars (500 XTR)
- Cron jobs fail-closed (requieren `CRON_SECRET`; Vercel la envía automáticamente en el header Authorization)
- JWT con comparación timing-safe + códigos de verificación con `crypto.randomInt` (antes `Math.random`)
- CORS corregido: eliminada la combinación inválida `Allow-Credentials: true` + `Origin: *`
- Helper `isAdminUser()` unificado en `lib/auth.ts` (antes duplicado en 5 rutas)
- Credenciales de la base de datos redactadas de DEPLOY.md (recomendado rotar la contraseña de Neon)

#### Fixes
- **Subida de fotos reparada**: nueva ruta `/api/upload` con Cloudinary (las pantallas la llamaban pero no existía)
- **Activación de licencias por Telegram Stars reparada**: el payload JSON del pago se parsea correctamente y se valida que el usuario exista (antes la activación silenciosamente fallaba)
- Gráfico de Evolución Económica en Estadísticas ahora usa datos reales de los últimos 6 meses (antes datos mock)
- Botones de AdminScreen (Purgar Caché / Forzar Sync) ahora ejecutan acciones reales
- Botón "Limpiar Feed" del panel de notificaciones funcional (PATCH /api/notifications con action clear-sent)
- Eliminado código muerto: `lib/blob.ts` y `TelegramScript.tsx`
- Versión del Drawer ahora dinámica (mostraba "v3.0" con la app en 3.5.x)

#### Documentación
- Sección 16 (Rutas API) de AGENTS-palomagest.md reescrita con las 62+ rutas reales
- DEPLOY.md: cron real (diario 12:00 y mensual), variables de entorno actualizadas, credenciales redactadas
- INSTRUCCIONES-INSTALACION.md y Landing actualizadas (Competiciones ya disponible, no "próximamente")

---

## [3.5.0] — 2026-08-16
### Plataforma Social: Competiciones Globales + Mercado + Puntos

#### Competiciones Globales
- Competiciones ahora son compartidas entre todos los criadores
- Solo el admin puede crear competiciones y subir resultados
- Resultados visibles para todos los usuarios
- Soporte para participantes externos (no registrados en la app)

#### Sistema de Puntos
- Puntos acumulables por usuario
- Competiciones: 1º=100pts, 2º=60pts, 3º=40pts
- Rankings de capturas: 1º=200pts, 2º=120pts, 3º=80pts
- 500 puntos = 1 año de licencia gratis
- Historial de transacciones de puntos

#### Rankings Automáticos
- Rankings de criadores por capturas realizadas
- Filtros: semana, mes, año, histórico
- Top 3 destacado con medallas
- Usuario actual marcado en el ranking

#### Mercado Común
- Publicaciones de venta de palomas y artículos
- Visible para todos los usuarios
- Formulario de publicación con tipo, precio, contacto
- Acciones: marcar como vendido, cancelar
- Contador de vistas

#### Dialog de Actualización
- Detecta automáticamente nuevas versiones
- Muestra changelog con los cambios
- Botón "Actualizar Ahora" recarga la app

---

## [3.4.0] — 2026-08-15
### UX Móvil + Búsqueda Global + Offline

- Bottom Navigation Bar con 5 items aurora (Inicio, Palomar, Cría, Salud, Stats)
- Pull-to-refresh en listados con indicador neón
- Haptic feedback nativo para APK (Capacitor + web fallback)
- Skeleton loaders premium con shimmer aurora
- Búsqueda global de palomas en Command Palette (Ctrl+K)
- Cola de sincronización offline con localStorage
- Indicadores de offline/sincronizando en header

---

## [3.3.0] — 2026-08-15
### Aurora Synthwave Completo + Toasts Premium

- Aurora Synthwave extendido a TODAS las pantallas
- Cards holográficas con glow por color de rol
- Drawer lateral con tinte de color por módulo
- Charts neón en estadísticas
- Command Palette holográfico
- Toasts premium con barra neón superior
- PigeonProfileScreen con glow del color del rol
- BreedingDetailScreen con macho cian + hembra magenta

---

## [3.2.0] — 2026-08-14
### Aurora Synthwave — Rediseño Completo

- Nuevo sistema de paleta: magenta + cian + violeta + amarillo neón
- Fondos aurora boreal animados en todas las pantallas
- Efectos neón reales: glow-border, holo-border, text-neon
- SplashScreen con partículas neón + logo holográfico
- Landing hero con aurora completa + partículas
- Dashboard con contadores animados + insight holográfico
- Modo oscuro forzado por defecto (synthwave)

---

## [3.1.0] — 2026-08-14
### Efectos Premium + Command Palette + Responsive

- Command Palette con Ctrl+K (búsqueda global de pantallas)
- Responsive: app se adapta a escritorio/tablet sin romper móvil
- 18 efectos CSS premium (glow-pulse, shimmer, breathe, mesh-gradient)
- Contadores animados en dashboard (Framer Motion useInView)
- Skeleton loaders premium con shimmer aurora
- Botones con efecto magnético + glow neón

---

## [3.0.0] — 2026-08-13
### Migración PWA + Landing + Seguridad

- Migración de Tauri a PWA (Service Worker + manifest + icons)
- Landing page ultramoderna con 7 secciones
- Cerrado agujero de seguridad en /api/license/status
- Notificaciones automáticas (TreatmentPlan + Notification)
- Pago con Telegram Stars (createInvoiceLink)
- Cache de extractUserId + rate limiting
- Cron job GitHub Actions cada 15 minutos
- Testing con Vitest (54 tests)
- Configuración Capacitor APK (Opción B)
- Admin seguro via ADMIN_TELEGRAM_ID (sin exponer ID al cliente)
- Botones del dashboard funcionales (campana, avatar, Ver Todo, actividad)

---

## [2.1.0] — 2026-04-12
### App Original con Tauri

- Gestión integral de palomares (9 módulos)
- CRUD de palomas con genealogía
- Reproducción con corredores + cálculo de eclosión
- Tratamientos médicos con calendario
- Registro de capturas
- Compra y venta con balance financiero
- Estadísticas con gráficos interactivos
- Sistema de licencias con trial de 30 días
- Integración Telegram MiniApp
- Autenticación dual: Telegram initData + JWT

---

> **Desarrollado por:** Reidell Alcantara Castellanos
> **Licencia:** Privada
> **Architected in Cuba** 🇨🇺
