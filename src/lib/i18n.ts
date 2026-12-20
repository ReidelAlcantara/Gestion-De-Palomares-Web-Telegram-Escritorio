// ============================================
// I18N — NÚCLEO PURO (V5 Fase A, plan V5 §6.8 P8-2)
// ============================================
// Internacionalización ES/EN de PalomaGest con SELECCIÓN MANUAL del
// idioma (directriz del plan V5: «no solo el idioma del teléfono» —
// el usuario elige, el sistema NO adivina por locale del navegador).
//
// Decisiones de diseño (todas dictadas por el plan V5 §5.3/§7.6):
//   1. Español es el idioma POR DEFECTO y la fuente de verdad: todo
//      lo no traducido aún (pantallas de módulos que se bilingüizan
//      por bloques) se muestra en español en AMBOS idiomas — la app
//      jamás muestra una cadena vacía ni un placeholder raro.
//   2. Fallback ES→EN: si a una clave le falta la traducción inglesa,
//      se muestra la española (mismo criterio inverso de seguridad).
//   3. Sin dependencias externas (no next-intl): el nicho exige APK
//      offline y ~2 KB de diccionario bastan para el shell; el
//      bundle PWA/APK no debe engordar (presupuesto de rendimiento
//      del plan V5 §7.5).
//   4. Función `t` PURA (locale y clave entran, cadena sale): sin
//      React, sin hooks — testeable con vitest sin jsdom y usable
//      desde cualquier componente vía el store de Zustand.
// ============================================

/** Idiomas soportados por la interfaz. 'es' es el valor por defecto. */
export type Locale = 'es' | 'en';

/** Lista de idiomas válidos (para validación de inputs y UI). */
export const LOCALES: readonly Locale[] = ['es', 'en'] as const;

/** Clave de localStorage donde persiste el idioma elegido (offline-first). */
export const LOCALE_STORAGE_KEY = 'palomagest-locale';

/**
 * Guarda de tipo: valida que un valor desconocido (localStorage, BD,
 * query param) sea un idioma soportado. Fail-closed: valor inválido →
 * false → el llamador se queda con el default 'es'.
 */
export function isLocale(value: unknown): value is Locale {
  return value === 'es' || value === 'en';
}

// ============================================
// DICCIONARIO ESPAÑOL (fuente de verdad)
// ============================================
// Cobertura de la Fase A: shell global de la app — navegación lateral
// (Drawer), cabecera, dashboard, configuración (incluye el selector
// de idioma y el equipo del palomar) y cadenas comunes. Las pantallas
// internas de los módulos se bilingüizan en bloques siguientes sin
// romper nada: siguen leyendo sus literales en español hasta que su
// clave entre aquí.
// ============================================
export const DICTIONARY_ES: Record<string, string> = {
  // --- Navegación lateral (Drawer) ---
  'nav.miPalomar': 'Mi Palomar',
  'nav.reproduccion': 'Reproducción',
  'nav.tratamientos': 'Tratamientos Médicos',
  'nav.capturas': 'Registro de Capturas',
  'nav.competiciones': 'Competiciones',
  'nav.compraVenta': 'Compra Venta',
  'nav.estadisticas': 'Estadísticas Generales',
  'nav.configuracion': 'Configuración',
  'nav.licencia': 'Licencia',

  // --- Drawer: cabecera y pie ---
  'drawer.loftFallback': 'Mi Palomar',
  'drawer.userFallback': 'usuario',
  'drawer.logout': 'Cerrar Sesión',

  // --- Cabecera (Header) ---
  'header.defaultTitle': 'PalomaGest',

  // --- Dashboard ---
  'dashboard.welcome': 'Bienvenido',
  'dashboard.summary': 'Resumen de tu palomar',
  'dashboard.greetingMorning': 'Buenos días',
  'dashboard.greetingAfternoon': 'Buenas tardes',
  'dashboard.greetingEvening': 'Buenas noches',
  'dashboard.userFallback': 'Palomero',
  'dashboard.resumenGlobal': 'Resumen Global',
  'dashboard.kpi.pigeons': 'Palomas',
  'dashboard.kpi.breeding': 'En Cría',
  'dashboard.kpi.health': 'Salud',
  'dashboard.kpi.captures': 'Capturas',
  'dashboard.quickActions': 'Acciones Inteligentes',
  'dashboard.qa.registerPigeon': 'Registrar Paloma',
  'dashboard.qa.newBreeding': 'Nueva Cría',
  'dashboard.qa.treatment': 'Tratamiento',
  'dashboard.recentActivity': 'Actividad Reciente',
  'dashboard.viewAll': 'Ver Todo',

  // --- Capturas (modo cuidador P8-1) ---
  'capture.caregiverNotice':
    'Viendo las capturas del palomar de {name} — el registro como cuidador necesita conexión',

  // --- Configuración: secciones y títulos ---
  'config.title': 'Configuración',
  'config.section.perfil': 'Perfil del Palomar',
  'config.section.sistema': 'Sistema',
  'config.section.listas': 'Mis Listas',
  'config.section.equipo': 'Equipo del Palomar',
  'config.section.equipoDesc':
    'Invita cuidadores: registran capturas en tu palomar mientras viajas',
  'config.section.idioma': 'Idioma / Language',
  'config.section.idiomaDesc': 'Elige el idioma de la interfaz (se aplica al instante)',
  'tab.help': 'Ayuda',
  'tab.profile': 'Mi Perfil',
  'tab.lists': 'Listas',
  'tab.appearance': 'Diseño',
  'tab.system': 'Sistema',

  // --- Equipo del palomar (P8-1) ---
  'team.title': 'Equipo del Palomar',
  'team.proRequired': 'El equipo del palomar es una función del plan Pro',
  'team.caregivers': 'Cuidadores',
  'team.noMembers': 'Aún no tienes cuidadores invitados',
  'team.noMembersDesc': 'Genera un código de invitación y compártelo con tu cuidador',
  'team.invite': 'Invitar cuidador',
  'team.inviteDesc': 'El código vence en 7 días y puede usarse una sola vez',
  'team.generateCode': 'Generar código',
  'team.codeReady': 'Código de invitación listo',
  'team.codeHint': 'Compártelo con tu cuidador: él lo canjea en su cuenta',
  'team.copy': 'Copiar',
  'team.copied': 'Copiado',
  'team.revoke': 'Revocar',
  'team.revokeConfirm':
    '¿Revocar el acceso de este cuidador a tu palomar? Dejará de ver tus datos de inmediato.',
  'team.you': 'Tú',
  'team.active': 'Activo',
  'team.revoked': 'Revocado',
  'team.joinTitle': 'Unirse a un palomar',
  'team.joinDesc': '¿Te invitaron a cuidar un palomar? Canjea el código del dueño',
  'team.joinCode': 'Código de invitación',
  'team.join': 'Unirme',
  'team.joinInvalid': 'Código inválido, vencido o ya usado',
  'team.joinOk': 'Ya colaboras en este palomar',
  'team.collaborating': 'Colaborando en el palomar de {name}',
  'team.collaboratingOnline': 'Modo cuidador: registro de capturas online',
  'team.backToMine': 'Volver a mi palomar',
  'team.switchedOwn': 'De vuelta en tu palomar',
  'team.caregiverOf': 'Palomares donde colaboras',

  // --- Genética (V5 Fase B, P1 — planificador de cruces y COI) ---
  'genetics.plannerTitle': 'Planificador de Cruces',
  'genetics.plannerSubtitle': 'Parejas ordenadas por COI esperado de la camada',
  'genetics.plannerAnchorLabel': 'Ejemplar ancla del cruce',
  'genetics.plannerAnchorPlaceholder': 'Escribe o elige la paloma a cruzar…',
  'genetics.plannerRun': 'Evaluar parejas posibles',
  'genetics.plannerDisclaimer': 'Orientación informativa: la app calcula y explica el COI, pero la decisión de cruzar siempre es tuya (la consanguinidad controlada es práctica común en colombicultura).',
  'genetics.plannerResultsFor': 'Parejas para',
  'genetics.plannerSearch': 'Filtrar por nombre…',
  'genetics.plannerEmpty': 'Sin parejas posibles ahora: no hay elegibles del sexo opuesto (libres de cría en curso).',
  'genetics.plannerIntro': 'Elige un ejemplar ancla y verás todas sus parejas posibles ordenadas de MENOS a MÁS consanguinidad, cada una con su COI esperado y la explicación de los ancestros compartidos.',
  'genetics.plannerOffline': 'El planificador necesita conexión: el cálculo corre en el servidor sobre el pedigrí completo. Sin red puedes seguir registrando cruces con normalidad.',
  'genetics.plannerError': 'No se pudo calcular el plan de cruces',

  // --- Salud 2.0 (V5 Fase C, P2: prevención, botiquín, retirada) ---
  'health.protocolsTitle': 'Calendario sanitario anual',
  'health.protocolNew': 'Nuevo plan',
  'health.protocolNewDesc': 'Plan preventivo recurrente para todo el palomar o un grupo: el bot te recuerda cada cita.',
  'health.protocolNameLabel': 'Nombre del plan',
  'health.protocolNamePlaceholder': 'Ej: Vacunación paramixo anual',
  'health.medicationLabel': 'Medicamento',
  'health.medicationPlaceholder': 'Metronidazol, Toltrazuril…',
  'health.dosageLabel': 'Dosis orientativa',
  'health.dosagePlaceholder': 'Ej: 5 ml / litro',
  'health.intervalLabel': 'Cada cuántos días',
  'health.anchorLabel': 'Fecha de referencia',
  'health.withdrawalLabel': 'Días de retirada',
  'health.scopeAllLabel': 'Todo el palomar',
  'health.scopeAllDesc': 'Aplica a todos los ejemplares',
  'health.notesLabel': 'Notas',
  'health.notesPlaceholder': 'Notas del plan preventivo…',
  'health.cancel': 'Cancelar',
  'health.save': 'Guardar',
  'health.protocolRequired': 'Completa el nombre y el medicamento del plan',
  'health.protocolCreated': 'Plan preventivo creado: el bot recordará sus citas',
  'health.protocolCreateError': 'No se pudo crear el plan preventivo',
  'health.protocolUpdateError': 'No se pudo actualizar el plan',
  'health.protocolDeleted': 'Plan preventivo eliminado',
  'health.protocolDeleteError': 'No se pudo eliminar el plan',
  'health.protocolsLoadError': 'No se pudo cargar el calendario sanitario',
  'health.protocolsEmpty': 'Sin planes preventivos',
  'health.protocolsEmptyDesc': 'Crea tu primer plan preventivo (vacunación anual, desparasitación pre-temporada…) y el bot te recordará cada aplicación.',
  'health.protocolsOnlineRequired': 'El calendario sanitario necesita conexión — los tratamientos siguen funcionando sin red',
  'health.intervalYear': 'Anual',
  'health.intervalYears': 'Cada {n} años',
  'health.intervalMonth': 'Mensual',
  'health.intervalMonths': 'Cada {n} meses',
  'health.intervalWeek': 'Semanal',
  'health.intervalDays': 'Cada {n} días',
  'health.scopeAllLoft': 'Todo el palomar',
  'health.scopeGroup': 'Grupo de {n}',
  'health.withdrawalDays': 'Retirada {n} d',
  'health.nextAppointment': 'Próxima cita: {date}',
  'health.noUpcoming': 'Sin cita en el horizonte',
  'health.pausedPlan': 'Plan en pausa',
  'health.botReminders': 'Aviso por bot',
  'health.stockTitle': 'Botiquín de medicamentos',
  'health.stockNew': 'Nuevo lote',
  'health.stockNewDesc': 'Frascos y sobres con vencimiento; el consumo se descuenta solo al registrar tratamientos.',
  'health.stockPresentation': 'Presentación',
  'health.stockQuantity': 'Unidades',
  'health.stockExpiryLabel': 'Fecha de vencimiento',
  'health.stockCreated': 'Lote añadido al botiquín',
  'health.stockCreateError': 'No se pudo crear el lote',
  'health.stockMedicationRequired': 'Indica el medicamento del lote',
  'health.stockRemoved': 'Lote retirado del botiquín',
  'health.stockRemoveError': 'No se pudo retirar el lote',
  'health.stockLoadError': 'No se pudo cargar el botiquín',
  'health.stockEmpty': 'Botiquín vacío',
  'health.stockEmptyDesc': 'Registra tus frascos y sobres: la app descuenta el consumo de cada tratamiento y avisa del vencimiento.',
  'health.stockOnlineRequired': 'El botiquín necesita conexión — los tratamientos siguen funcionando sin red',
  'health.stockProTitle': 'El botiquín es una función del plan Pro',
  'health.stockProDesc': 'Controla frascos y sobres con fecha de vencimiento y consumo derivado de tus tratamientos.',
  'health.stockGoPro': 'Pasar a Pro',
  'health.stockLots': 'Lotes',
  'health.stockExpiring': 'Por vencer',
  'health.stockLow': 'Bajo',
  'health.stockExpired': 'Vencido',
  'health.stockExpiry': 'Vence {date}',
  'health.stockConsumed': 'Consumidos {n} por tratamientos',

  // --- Idioma (P8-2) ---
  'lang.es': 'Español',
  'lang.en': 'English',
  // --- V5 Fase E: Liga digital y clubes (pestaña Clubes de Competiciones) ---
  'clubs.title': 'Liga digital y clubes',
  'clubs.loadError': 'No se pudo cargar tus clubes',
  'clubs.found': 'Fundar club',
  'clubs.foundDesc': 'Tu club con página pública (slug), torneos y tabla de posiciones en vivo.',
  'clubs.nameLabel': 'Nombre del club',
  'clubs.namePlaceholder': 'Club Colombofilo…',
  'clubs.locationLabel': 'Localidad (opcional)',
  'clubs.locationPlaceholder': 'La Habana, Cuba',
  'clubs.rulesLabel': 'Reglamento (opcional)',
  'clubs.rulesPlaceholder': 'Unas palabras sobre las reglas del club',
  'clubs.slugNote': 'El slug público se genera del nombre (p. ej. «club-habana») — es la dirección de la página pública del club.',
  'clubs.founded': 'Club fundado — ya eres su organizador',
  'clubs.foundError': 'No se pudo fundar el club',
  'clubs.nameRequired': 'El nombre del club es obligatorio',
  'clubs.join': 'Unirme con código',
  'clubs.joinDesc': 'Introduce el código de invitación de 8 caracteres que te dio el organizador del club.',
  'clubs.codeLabel': 'Código de invitación',
  'clubs.codeNote': 'Los códigos caducan a los 7 días y sirven una sola vez.',
  'clubs.codeInvalid': 'Código inválido: 8 caracteres del alfabeto sin ambiguos',
  'clubs.joined': 'Te uniste al club {name}',
  'clubs.joinError': 'No se pudo unir al club',
  'clubs.organizer': 'Organizador',
  'clubs.issueInvite': 'Invitar',
  'clubs.inviteIssued': 'Invitación emitida',
  'clubs.inviteError': 'No se pudo emitir la invitación',
  'clubs.inviteCode': 'Código (cópialo ahora)',
  'clubs.codeCopied': 'Código copiado',
  'clubs.copy': 'Copiar',
  'clubs.newTournament': 'Torneo',
  'clubs.newTournamentDesc': 'Torneo de temporada con jornadas y puntuación configurable (por defecto 1º=10 · 2º=6 · 3º=4).',
  'clubs.tournamentNameLabel': 'Nombre del torneo',
  'clubs.tournamentNamePlaceholder': 'Torneo Apertura 2027',
  'clubs.tournamentDescLabel': 'Categorías / descripción (opcional)',
  'clubs.tournamentDescPlaceholder': 'Categoría única, dos categorías…',
  'clubs.tournamentNameRequired': 'El nombre del torneo es obligatorio',
  'clubs.tournamentCreated': 'Torneo creado',
  'clubs.tournamentError': 'No se pudo crear el torneo',
  'clubs.scoringNote': 'La puntuación se configura al crear el torneo (hasta 10 categorías de 1 a 999 puntos). El organizador abre jornadas, las cierra y carga los resultados — la tabla en vivo se recalcula sola.',
  'clubs.tournamentsLoadError': 'No se pudieron cargar los torneos del club',
  'clubs.noTournaments': 'Sin torneos aún — monta el primero',
  'clubs.rounds': 'jornadas',
  'clubs.categories': 'cat. de puntaje',
  'clubs.status.scheduled': 'Programado',
  'clubs.status.in_progress': 'En curso',
  'clubs.status.completed': 'Completado',
  'clubs.status.cancelled': 'Cancelado',
  'clubs.liveStandings': 'Tabla de posiciones en vivo',
  'clubs.member': 'Miembro',
  'clubs.points': 'Pts',
  'clubs.wins': 'Victorias',
  'clubs.lastRound': 'Jornada {n}',
  'clubs.empty': 'Aún no participas en ningún club',
  'clubs.emptyDesc': 'Funda el tuyo o únete con el código de invitación de tu organizador — torneos, tabla en vivo y página pública del club.',
  'clubs.onlineRequired': 'Los clubes y torneos necesitan conexión — tus capturas y tratamientos siguen funcionando sin red',
  'clubs.cancel': 'Cancelar',
  'clubs.save': 'Guardar',
  'clubs.joinConfirm': 'Unirme',
  'clubs.expand': 'Ver torneos',
  'clubs.collapse': 'Ocultar torneos',

  // --- V5 Fase F: Comunidad y mercado 2.0 (pestaña del módulo Compra-Venta) ---
  'common.currency': 'Moneda',
  'common.edit': 'Editar',
  'common.cancel': 'Cancelar',
  'community.loadError': 'No se pudo cargar la comunidad',
  'community.offlineNotice': 'La comunidad (subastas, se busca, perfil e insignias) necesita conexión — el resto de la app sigue funcionando sin red.',
  'community.reputationNoReviews': 'Sin reseñas aún',
  'community.unpaidBadge': 'Subastas ganadas sin pagar',

  // --- V5 Fase G: Copiloto IA (P5, pantalla Copiloto) ---
  'copilot.title': 'Copiloto IA',
  'copilot.subtitle': 'Pregunta a tu palomar: responde con tus datos reales',
  'copilot.tabChat': 'Chat',
  'copilot.tabInsights': 'Informe',
  'copilot.tabTools': 'Herramientas',
  'copilot.tabPrivacy': 'Privacidad',
  'copilot.chatIntro': 'Pregúntame lo que quieras de tu palomar: «¿cómo va mi palomar?», «¿qué reproducciones tengo activas?», «¿cómo van las capturas?», «¿cuánto he gastado este año?»… Respondo con los datos reales de tu cuenta.',
  'copilot.chatPlaceholder': 'Pregunta a tu palomar…',
  'copilot.privacyNote': 'Tu pregunta nunca se guarda: solo se registra la intención (auditoría sin datos personales).',
  'copilot.quotaLeft': 'Te quedan {n} consultas hoy',
  'copilot.proGate': 'El copiloto es una función del plan Pro. Actívala para preguntar a tu palomar.',
  'copilot.proGateTitle': 'Función exclusiva del plan Pro',
  'copilot.upgrade': 'Ver plan Pro',
  'copilot.netError': 'No pude responder ahora — reintenta en unos momentos.',
  'copilot.insightsTitle': 'Hallazgos de la semana',
  'copilot.insightsError': 'No pude cargar el informe semanal.',
  'copilot.signalCaptures': 'Tendencia de capturas',
  'copilot.signalInbreeding': 'Consanguinidad',
  'copilot.signalWithdrawal': 'Retiradas y botiquín',
  'copilot.insightsBotNote': 'Este informe llega cada semana al bot de Telegram (lunes 09:00).',
  'copilot.photoTitle': 'Análisis de foto del ejemplar',
  'copilot.photoDesc': 'Valoración educativa: calidad de la foto para la ficha y observaciones fenotípicas de la paleta.',
  'copilot.photoPick': 'Elegir foto',
  'copilot.photoError': 'El análisis de foto falló',
  'copilot.crossingTitle': 'Cruce explicado',
  'copilot.crossingDesc': 'Recomendación de pareja con justificación (COI, linaje) sobre el planificador de cruces.',
  'copilot.crossingPlaceholder': 'Escribe el nombre del ejemplar…',
  'copilot.crossingError': 'El cruce explicado falló',
  'copilot.forecastTitle': 'Pronóstico de temporada',
  'copilot.forecastDesc': 'Proyección estadística con intervalos — siempre estimación, nunca promesa.',
  'copilot.forecastNoSeasons': 'Aún no tienes temporadas: crea una en Capturas para proyectar.',
  'copilot.forecastError': 'El pronóstico no pudo calcularse',
  'copilot.privacyTitle': 'Qué datos salen y cuáles no',
  'copilot.privacy1': 'Las respuestas se construyen con agregaciones de TU cuenta (conteos, sumas, promedios) — nunca se envían a servicios externos.',
  'copilot.privacy2': 'Tu pregunta no se guarda: el registro de auditoría guarda solo la intención detectada, la latencia y el número de registros usados.',
  'copilot.privacy3': 'El punto de captura y el rival jamás aparecen en las respuestas del copiloto.',
  'copilot.privacy4': 'El análisis de foto corre localmente en el servidor y no se persiste: ni la imagen ni sus métricas.',

  // Subastas (P6-2)
  'community.auction.subtitle': 'Subastas temporales con cierre y anti-sniping',
  'community.auction.proNote': 'Pujar es gratis — publicar es función Pro',
  'community.auction.new': 'Nueva subasta',
  'community.auction.newDesc': 'Publica con precio inicial y cierre temporal (1 h a 30 días). Las pujas en los últimos 2 minutos extienden el cierre.',
  'community.auction.closesRequired': 'Elige fecha y hora de cierre',
  'community.auction.proRequired': 'Publicar subastas es una función del plan Pro',
  'community.auction.created': 'Subasta publicada',
  'community.auction.titleLabel': 'Título',
  'community.auction.titlePlaceholder': 'Hembra Cría «La Joya»…',
  'community.auction.pigeonLabel': 'Ejemplar (opcional)',
  'community.auction.noPigeon': 'Sin ejemplar vinculado (artículo)',
  'community.auction.startPriceLabel': 'Precio inicial',
  'community.auction.closesLabel': 'Cierre',
  'community.auction.closesNote': 'Entre 1 hora y 30 días desde ahora',
  'community.auction.descLabel': 'Descripción (opcional)',
  'community.auction.descPlaceholder': 'Origen, palmarés, condiciones de entrega…',
  'community.auction.publish': 'Publicar subasta',
  'community.auction.tabOpen': 'Abiertas',
  'community.auction.tabMine': 'Mías',
  'community.auction.tabBidding': 'Sigo',
  'community.auction.emptyOpen': 'No hay subastas abiertas ahora mismo — vuelve en un rato',
  'community.auction.emptyMine': 'Todavía no has publicado subastas',
  'community.auction.emptyBidding': 'No estás pujando en ninguna subasta',
  'community.auction.statusOpen': 'Abierta',
  'community.auction.statusSettled': 'Pagada',
  'community.auction.statusUnpaid': 'Impago',
  'community.auction.statusClosed': 'Cerrada',
  'community.auction.statusCancelled': 'Retirada',
  'community.auction.unpaidFlag': 'ganador sin pagar',
  'community.auction.myBid': 'Mi puja:',
  'community.auction.endsIn': 'termina en',
  'community.auction.ended': 'terminó el',
  'community.auction.extendedTimes': '+{n} extensiones anti-snipe',
  'community.auction.reputationSeller': 'reputación del vendedor',
  'community.auction.viewPigeon': 'Ver ficha',
  'community.auction.winnerLabel': 'Ganador',
  'community.auction.bidLabel': 'Tu puja',
  'community.auction.minBid': 'Mínimo',
  'community.auction.bid': 'Pujar',
  'community.auction.snipeNote': 'Puja en los últimos 2 min: el cierre se extiende 2 min más para que nadie dispare en la campana.',
  'community.auction.snipeExtended': '¡Puja aceptada — cierre extendido 2 min (anti-sniping)!',
  'community.auction.bidPlaced': 'Puja colocada',
  'community.auction.bidError': 'La puja no se aceptó',
  'community.auction.sellerZone': 'Gestión del vendedor',
  'community.auction.cancel': 'Retirar subasta',
  'community.auction.cancelled': 'Subasta retirada',
  'community.auction.confirmPaid': 'Confirmar pago',
  'community.auction.settled': 'Pago confirmado — ya pueden valorarse',
  'community.auction.markUnpaid': 'Sin pagar',
  'community.auction.unpaidMarked': 'Constancia de impago registrada',
  'community.auction.historyLabel': 'Historial de pujas',
  'community.auction.noBids': 'Aún sin pujas',
  'community.auction.snipeFooter': 'Anti-snipe: puja con ≤ 2 min de cierre extiende 2 min (tope transparente por subasta)',

  // Reputación (P6-3)
  'community.rating.title': 'Valorar a la contraparte',
  'community.rating.placeholder': '¿Cómo fue el trato? (opcional)',
  'community.rating.submit': 'Enviar valoración',
  'community.rating.thanks': '¡Gracias! Tu valoración fortalece la plaza',
  'community.rating.alreadyRated': 'Ya valoraste esta subasta',

  // Se busca (P6-5)
  'community.sebusca.subtitle': 'Alertas de palomas perdidas por zona',
  'community.sebusca.new': 'Publicar «se busca»',
  'community.sebusca.newDesc': 'Alerta comunitaria por zona: anillo o color, zona y última vez vista. Nunca coordenadas.',
  'community.sebusca.created': 'Alerta publicada — visible para toda la comunidad',
  'community.sebusca.quota': 'Límite Free: 2 alertas activas (encontrar o retirar libera cupo)',
  'community.sebusca.found': '¡La paloma apareció! Alerta cerrada',
  'community.sebusca.cancelled': 'Alerta retirada',
  'community.sebusca.empty': 'No hay alertas activas — la comunidad está a la espera',
  'community.sebusca.by': 'De',
  'community.sebusca.you': 'ti',
  'community.sebusca.lastSeen': 'vista el',
  'community.sebusca.markFound': '¡Apareció!',
  'community.sebusca.withdraw': 'Retirar',
  'community.sebusca.mine': 'Mis alertas',
  'community.sebusca.noRing': 'Paloma',
  'community.sebusca.statusActive': 'Activa',
  'community.sebusca.statusFound': 'Encontrada',
  'community.sebusca.statusCancelled': 'Retirada',
  'community.sebusca.pigeonLabel': 'Ejemplar registrado (opcional)',
  'community.sebusca.noPigeon': 'No está registrada en mi palomar',
  'community.sebusca.ringLabel': 'Anillo',
  'community.sebusca.colorLabel': 'Color/plumaje',
  'community.sebusca.zoneLabel': 'Zona donde se perdió',
  'community.sebusca.zonePlaceholder': 'Ej.: Reparto Kohly, La Habana',
  'community.sebusca.zoneNote': 'Zona como texto — el punto de captura nunca se publica',
  'community.sebusca.lastSeenLabel': 'Última vez vista (opcional)',
  'community.sebusca.notesLabel': 'Notas (opcional)',
  'community.sebusca.publish': 'Publicar alerta',

  // Perfil público (P6-1) + tarjeta (P6-6)
  'community.profile.yours': 'Tu perfil público',
  'community.profile.saved': 'Perfil actualizado',
  'community.profile.created': '¡Perfil público creado! Tu página vive en /loft/',
  'community.profile.proRequired': 'El perfil público del palomar es una función del plan Pro',
  'community.profile.removed': 'Perfil público retirado',
  'community.profile.shareTitle': 'Tarjeta para presumir',
  'community.profile.shareNote': 'Comparte tu página pública con portada, destacados y temporada — se previsualiza en el chat.',
  'community.profile.shareText': '🐤 {name} — perfil público del palomar en PalomaGest:\n{url}',
  'community.profile.copied': 'Enlace copiado',
  'community.profile.copy': 'Copiar',
  'community.profile.remove': 'Retirar perfil público',
  'community.profile.noneTitle': 'Presume tu palomar',
  'community.profile.noneDesc': 'Página pública opt-in /loft/tu-palomar con portada, ejemplares destacados, temporada e insignias. Función Pro.',
  'community.profile.create': 'Crear mi página pública',
  'community.profile.editTitle': 'Editar perfil público',
  'community.profile.createTitle': 'Crear perfil público',
  'community.profile.editDesc': 'Cambia presentación, destacados y qué estadísticas se publican.',
  'community.profile.createDesc': 'Elige el nombre público y la bio de tu página /loft/[slug].',
  'community.profile.nameLabel': 'Nombre público del palomar',
  'community.profile.nameNote': 'El slug público se deriva del nombre (p. ej. «Palomar El Cielo» → palomar-el-cielo)',
  'community.profile.bioLabel': 'Bio pública (opcional)',
  'community.profile.featuredLabel': 'Ejemplares destacados (máx 6)',
  'community.profile.featuredNote': 'Los que quieran presumir en la portada — tuyos y vivos',
  'community.profile.statsLabel': 'Estadísticas de temporada',
  'community.profile.statsNote': 'Jornadas, capturas y top velocidad en la página pública',
  'community.profile.save': 'Guardar cambios',
  'community.profile.publish': 'Crear página',
  'community.profile.removeConfirmTitle': '¿Retirar tu perfil público?',
  'community.profile.removeConfirmDesc': 'La página /loft/[slug] dejará de existir al instante. Tus datos del palomar NO se tocan.',

  // Insignias (P6-7)
  'community.badges.title': 'Insignias',
  'community.badges.evaluate': 'Evaluar hitos',
  'community.badges.newEarned': '¡{n} insignia(s) nueva(s) desbloqueada(s)!',
  'community.badges.noNew': 'Sin nuevas insignias por ahora — sigue usando la app',
  'community.badges.empty': 'Aún sin insignias — evalúa tus hitos y empieza con el bronce',
  'community.badges.new': 'Nueva',
  'community.badges.earned': 'Ganada el',
  'community.badges.progressTitle': 'Progreso al próximo hito',
  'community.badges.maxTier': 'máximo alcanzado',
  'community.badges.diamondDone': 'Diamante conseguido en esta categoría',
  'community.badges.catPalomar': 'Palomar',
  'community.badges.catCapturas': 'Capturas',
  'community.badges.catPedigri': 'Pedigrí',
  'community.badges.catSalud': 'Salud',
  'community.badges.catCompeticion': 'Competición',

  // ============================================
  // V5 Fase H (plan V5 §5 P7): telemetría, API v1 y CSV — claves de
  // la pestaña Telemetría (Capturas), el panel de tokens de la
  // Configuración y los botones de exportación a hoja de cálculo.
  // ============================================
  // — Telemetría (Capturas) —
  'telemetry.title': 'Telemetría',
  'telemetry.subtitle': 'Pistas GPS de tus sueltas (GPX/KML)',
  'telemetry.newTrack': 'Importar pista',
  'telemetry.name': 'Nombre de la pista',
  'telemetry.file': 'Archivo',
  'telemetry.filePlaceholder': 'Selecciona el GPX/KML de tu reloj',
  'telemetry.import': 'Importar',
  'telemetry.importing': 'Importando…',
  'telemetry.imported': 'Pista importada',
  'telemetry.empty': 'Sin pistas todavía — importa el GPX de tu reloj y resume la suelta',
  'telemetry.onlineOnly': 'La importación de pistas necesita conexión (función online declarada)',
  'telemetry.points': '{n} puntos',
  'telemetry.download': 'Descargar original',
  'telemetry.delete': 'Eliminar',
  'telemetry.deleteConfirm': '¿Eliminar la pista «{name}»? No afecta a tus capturas.',
  'telemetry.deleted': 'Pista eliminada',
  'telemetry.freeHint': 'Plan Free: 2 pistas — borrar libera el cupo',
  'telemetry.invalidFile': 'El archivo no trae una pista válida',

  // — Tokens de API (Configuración → Sistema) —
  'tokens.title': 'API e integraciones',
  'tokens.subtitle': 'Tokens de acceso para la API v1 (plan Pro)',
  'tokens.create': 'Nuevo token',
  'tokens.name': 'Nombre del token',
  'tokens.namePlaceholder': 'p. ej. «Script del club»',
  'tokens.createdTitle': 'Token creado — cópialo AHORA',
  'tokens.createdDesc': 'Este token NO volverá a mostrarse. Cópialo y guárdalo donde guardas tus contraseñas.',
  'tokens.copy': 'Copiar',
  'tokens.copied': 'Copiado',
  'tokens.use': '{n} peticiones',
  'tokens.neverUsed': 'Sin usar',
  'tokens.revoked': 'Revocado',
  'tokens.revoke': 'Revocar',
  'tokens.revokeConfirm': '¿Revocar «{name}»? Los scripts que lo usen dejarán de entrar al instante.',
  'tokens.revokedToast': 'Token revocado',
  'tokens.empty': 'Sin tokens — crea uno para conectar tus scripts con tus datos',
  'tokens.proGate': 'La API v1 es función del plan Pro',
  'tokens.maxReached': 'Ya tienes 5 tokens activos — revoca alguno para crear otro',
  'tokens.docsHint': 'Guía de uso: docs/API-V1.md del repositorio',

  // — Exportación CSV (Configuración → Sistema) —
  'csv.title': 'Exportar a hoja de cálculo',
  'csv.pigeons': 'CSV de palomas',
  'csv.captures': 'CSV de capturas',
  'csv.hint': 'Descarga tus palomas o capturas en CSV para Excel (separador «;», UTF-8)',

};

// ============================================
// DICCIONARIO INGLÉS
// ============================================
// Mismas claves que ES. Si una clave falta aquí, `t` devuelve la
// española (fail-safe documentado arriba).
// ============================================
export const DICTIONARY_EN: Record<string, string> = {
  // --- Navegación lateral (Drawer) ---
  'nav.miPalomar': 'My Loft',
  'nav.reproduccion': 'Breeding',
  'nav.tratamientos': 'Medical Treatments',
  'nav.capturas': 'Capture Log',
  'nav.competiciones': 'Competitions',
  'nav.compraVenta': 'Buy & Sell',
  'nav.estadisticas': 'Statistics',
  'nav.configuracion': 'Settings',
  'nav.licencia': 'License',

  // --- Drawer: cabecera y pie ---
  'drawer.loftFallback': 'My Loft',
  'drawer.userFallback': 'user',
  'drawer.logout': 'Log Out',

  // --- Cabecera (Header) ---
  'header.defaultTitle': 'PalomaGest',

  // --- Dashboard ---
  'dashboard.welcome': 'Welcome',
  'dashboard.summary': 'Your loft at a glance',
  'dashboard.greetingMorning': 'Good morning',
  'dashboard.greetingAfternoon': 'Good afternoon',
  'dashboard.greetingEvening': 'Good evening',
  'dashboard.userFallback': 'Fancier',
  'dashboard.resumenGlobal': 'Global Overview',
  'dashboard.kpi.pigeons': 'Pigeons',
  'dashboard.kpi.breeding': 'Breeding',
  'dashboard.kpi.health': 'Health',
  'dashboard.kpi.captures': 'Captures',
  'dashboard.quickActions': 'Smart Actions',
  'dashboard.qa.registerPigeon': 'Add Pigeon',
  'dashboard.qa.newBreeding': 'New Pairing',
  'dashboard.qa.treatment': 'Treatment',
  'dashboard.recentActivity': 'Recent Activity',
  'dashboard.viewAll': 'View All',

  // --- Capturas (modo cuidador P8-1) ---
  'capture.caregiverNotice':
    'Browsing {name}\u2019s loft captures — logging as a caregiver needs a connection',

  // --- Configuración: secciones y títulos ---
  'config.title': 'Settings',
  'config.section.perfil': 'Loft Profile',
  'config.section.sistema': 'System',
  'config.section.listas': 'My Lists',
  'config.section.equipo': 'Loft Team',
  'config.section.equipoDesc': 'Invite caregivers: they log captures in your loft while you travel',
  'config.section.idioma': 'Language / Idioma',
  'config.section.idiomaDesc': 'Choose the interface language (applies instantly)',
  'tab.help': 'Help',
  'tab.profile': 'My Profile',
  'tab.lists': 'Lists',
  'tab.appearance': 'Design',
  'tab.system': 'System',

  // --- Equipo del palomar (P8-1) ---
  'team.title': 'Loft Team',
  'team.proRequired': 'The loft team is a Pro plan feature',
  'team.caregivers': 'Caregivers',
  'team.noMembers': 'No caregivers invited yet',
  'team.noMembersDesc': 'Generate an invite code and share it with your caregiver',
  'team.invite': 'Invite caregiver',
  'team.inviteDesc': 'The code expires in 7 days and can be used once',
  'team.generateCode': 'Generate code',
  'team.codeReady': 'Invite code ready',
  'team.codeHint': 'Share it with your caregiver: they redeem it from their account',
  'team.copy': 'Copy',
  'team.copied': 'Copied',
  'team.revoke': 'Revoke',
  'team.revokeConfirm':
    'Revoke this caregiver\u2019s access to your loft? They will stop seeing your data immediately.',
  'team.you': 'You',
  'team.active': 'Active',
  'team.revoked': 'Revoked',
  'team.joinTitle': 'Join a loft',
  'team.joinDesc': 'Were you invited to look after a loft? Redeem the owner\u2019s code',
  'team.joinCode': 'Invite code',
  'team.join': 'Join',
  'team.joinInvalid': 'Invalid, expired or already used code',
  'team.joinOk': 'You now collaborate in this loft',
  'team.collaborating': 'Collaborating in {name}\u2019s loft',
  'team.collaboratingOnline': 'Caregiver mode: online capture logging',
  'team.backToMine': 'Back to my loft',
  'team.switchedOwn': 'Back in your own loft',
  'team.caregiverOf': 'Lofts where you collaborate',

  // --- Genetics (V5 Phase B, P1 — cross planner and COI) ---
  'genetics.plannerTitle': 'Cross Planner',
  'genetics.plannerSubtitle': 'Pairs ranked by expected clutch COI',
  'genetics.plannerAnchorLabel': 'Anchor bird for the cross',
  'genetics.plannerAnchorPlaceholder': 'Type or pick the bird to mate…',
  'genetics.plannerRun': 'Evaluate possible pairs',
  'genetics.plannerDisclaimer': 'Guidance only: the app computes and explains the COI, but the crossing decision is always yours (controlled inbreeding is common practice in pigeon fancying).',
  'genetics.plannerResultsFor': 'Pairs for',
  'genetics.plannerSearch': 'Filter by name…',
  'genetics.plannerEmpty': 'No possible pairs right now: no eligible birds of the opposite sex (free from an active breeding).',
  'genetics.plannerIntro': 'Pick an anchor bird and you will see all its possible pairs ranked from LEAST to MOST inbreeding, each with its expected COI and the explanation of shared ancestors.',
  'genetics.plannerOffline': 'The planner needs a connection: the calculation runs on the server over the full pedigree. Offline you can still register breedings as usual.',
  'genetics.plannerError': 'Could not compute the cross plan',

  // --- Salud 2.0 (V5 Fase C, P2: prevención, botiquín, retirada) ---
  'health.protocolsTitle': 'Yearly health calendar',
  'health.protocolNew': 'New plan',
  'health.protocolNewDesc': 'Recurring preventive plan for the whole loft or a group: the bot reminds you of every appointment.',
  'health.protocolNameLabel': 'Plan name',
  'health.protocolNamePlaceholder': 'E.g. Annual paramyxovirus vaccination',
  'health.medicationLabel': 'Medication',
  'health.medicationPlaceholder': 'Metronidazole, Toltrazuril…',
  'health.dosageLabel': 'Guideline dosage',
  'health.dosagePlaceholder': 'E.g. 5 ml / liter',
  'health.intervalLabel': 'Every how many days',
  'health.anchorLabel': 'Reference date',
  'health.withdrawalLabel': 'Withdrawal days',
  'health.scopeAllLabel': 'Whole loft',
  'health.scopeAllDesc': 'Applies to every bird',
  'health.notesLabel': 'Notes',
  'health.notesPlaceholder': 'Notes for the preventive plan…',
  'health.cancel': 'Cancel',
  'health.save': 'Save',
  'health.protocolRequired': 'Fill in the plan name and medication',
  'health.protocolCreated': 'Preventive plan created: the bot will remind you of its appointments',
  'health.protocolCreateError': 'Could not create the preventive plan',
  'health.protocolUpdateError': 'Could not update the plan',
  'health.protocolDeleted': 'Preventive plan deleted',
  'health.protocolDeleteError': 'Could not delete the plan',
  'health.protocolsLoadError': 'Could not load the health calendar',
  'health.protocolsEmpty': 'No preventive plans yet',
  'health.protocolsEmptyDesc': 'Create your first preventive plan (annual vaccination, pre-season deworming…) and the bot will remind you of every application.',
  'health.protocolsOnlineRequired': 'The health calendar needs a connection — treatments keep working offline',
  'health.intervalYear': 'Yearly',
  'health.intervalYears': 'Every {n} years',
  'health.intervalMonth': 'Monthly',
  'health.intervalMonths': 'Every {n} months',
  'health.intervalWeek': 'Weekly',
  'health.intervalDays': 'Every {n} days',
  'health.scopeAllLoft': 'Whole loft',
  'health.scopeGroup': 'Group of {n}',
  'health.withdrawalDays': 'Withdrawal {n} d',
  'health.nextAppointment': 'Next appointment: {date}',
  'health.noUpcoming': 'No appointment in sight',
  'health.pausedPlan': 'Paused plan',
  'health.botReminders': 'Bot reminder',
  'health.stockTitle': 'Medication cabinet',
  'health.stockNew': 'New batch',
  'health.stockNewDesc': 'Bottles and sachets with expiry; consumption is deducted automatically as you log treatments.',
  'health.stockPresentation': 'Presentation',
  'health.stockQuantity': 'Units',
  'health.stockExpiryLabel': 'Expiry date',
  'health.stockCreated': 'Batch added to the cabinet',
  'health.stockCreateError': 'Could not create the batch',
  'health.stockMedicationRequired': 'Enter the medication of the batch',
  'health.stockRemoved': 'Batch removed from the cabinet',
  'health.stockRemoveError': 'Could not remove the batch',
  'health.stockLoadError': 'Could not load the cabinet',
  'health.stockEmpty': 'Empty cabinet',
  'health.stockEmptyDesc': 'Register your bottles and sachets: the app deducts consumption from each treatment and warns you about expiry.',
  'health.stockOnlineRequired': 'The medication cabinet needs a connection — treatments keep working offline',
  'health.stockProTitle': 'The cabinet is a Pro plan feature',
  'health.stockProDesc': 'Track bottles and sachets with expiry dates and consumption derived from your treatments.',
  'health.stockGoPro': 'Go Pro',
  'health.stockLots': 'Batches',
  'health.stockExpiring': 'Expiring',
  'health.stockLow': 'Low',
  'health.stockExpired': 'Expired',
  'health.stockExpiry': 'Expires {date}',
  'health.stockConsumed': '{n} consumed by treatments',

  // --- Idioma (P8-2) ---
  'lang.es': 'Español',
  'lang.en': 'English',
  // --- V5 Fase E: Digital league and clubs (Clubs tab of Competitions) ---
  'clubs.title': 'Digital league & clubs',
  'clubs.loadError': 'Could not load your clubs',
  'clubs.found': 'Found club',
  'clubs.foundDesc': 'Your club with a public page (slug), tournaments and live standings.',
  'clubs.nameLabel': 'Club name',
  'clubs.namePlaceholder': 'Pigeon Racing Club…',
  'clubs.locationLabel': 'Location (optional)',
  'clubs.locationPlaceholder': 'Havana, Cuba',
  'clubs.rulesLabel': 'Rules (optional)',
  'clubs.rulesPlaceholder': 'A few words about the club rules',
  'clubs.slugNote': 'The public slug is generated from the name (e.g. "club-habana") — it is the address of the club\'s public page.',
  'clubs.founded': 'Club founded — you are its organizer',
  'clubs.foundError': 'Could not found the club',
  'clubs.nameRequired': 'The club name is required',
  'clubs.join': 'Join with code',
  'clubs.joinDesc': 'Enter the 8-character invitation code the club organizer gave you.',
  'clubs.codeLabel': 'Invitation code',
  'clubs.codeNote': 'Codes expire after 7 days and work exactly once.',
  'clubs.codeInvalid': 'Invalid code: 8 characters, no ambiguous symbols',
  'clubs.joined': 'You joined the club {name}',
  'clubs.joinError': 'Could not join the club',
  'clubs.organizer': 'Organizer',
  'clubs.issueInvite': 'Invite',
  'clubs.inviteIssued': 'Invitation issued',
  'clubs.inviteError': 'Could not issue the invitation',
  'clubs.inviteCode': 'Code (copy it now)',
  'clubs.codeCopied': 'Code copied',
  'clubs.copy': 'Copy',
  'clubs.newTournament': 'Tournament',
  'clubs.newTournamentDesc': 'Season tournament with rounds and configurable scoring (default 1st=10 · 2nd=6 · 3rd=4).',
  'clubs.tournamentNameLabel': 'Tournament name',
  'clubs.tournamentNamePlaceholder': 'Opening Tournament 2027',
  'clubs.tournamentDescLabel': 'Categories / description (optional)',
  'clubs.tournamentDescPlaceholder': 'Single category, two categories…',
  'clubs.tournamentNameRequired': 'The tournament name is required',
  'clubs.tournamentCreated': 'Tournament created',
  'clubs.tournamentError': 'Could not create the tournament',
  'clubs.scoringNote': 'Scoring is configured when creating the tournament (up to 10 categories of 1-999 points). The organizer opens rounds, closes them and uploads results — the live table recalculates itself.',
  'clubs.tournamentsLoadError': 'Could not load the club tournaments',
  'clubs.noTournaments': 'No tournaments yet — set up the first one',
  'clubs.rounds': 'rounds',
  'clubs.categories': 'scoring categories',
  'clubs.status.scheduled': 'Scheduled',
  'clubs.status.in_progress': 'In progress',
  'clubs.status.completed': 'Completed',
  'clubs.status.cancelled': 'Cancelled',
  'clubs.liveStandings': 'Live standings',
  'clubs.member': 'Member',
  'clubs.points': 'Pts',
  'clubs.wins': 'Wins',
  'clubs.lastRound': 'Round {n}',
  'clubs.empty': 'You are not in any club yet',
  'clubs.emptyDesc': 'Found yours or join with your organizer\'s invitation code — tournaments, live table and the club\'s public page.',
  'clubs.onlineRequired': 'Clubs and tournaments need a connection — your captures and treatments keep working offline',
  'clubs.cancel': 'Cancel',
  'clubs.save': 'Save',
  'clubs.joinConfirm': 'Join',
  'clubs.expand': 'View tournaments',
  'clubs.collapse': 'Hide tournaments',

  // --- V5 Fase F: Comunidad y mercado 2.0 (Compra-Venta module tab) ---
  'common.currency': 'Currency',
  'common.edit': 'Edit',
  'common.cancel': 'Cancel',
  'community.loadError': 'Could not load the community',
  'community.offlineNotice': 'The community (auctions, lost alerts, profile and badges) needs a connection — the rest of the app keeps working offline.',
  'community.reputationNoReviews': 'No reviews yet',
  'community.unpaidBadge': 'Auctions won without paying',

  // --- V5 Phase G: AI Copilot (P5, Copilot screen) ---
  'copilot.title': 'AI Copilot',
  'copilot.subtitle': 'Ask your loft: it answers with your real data',
  'copilot.tabChat': 'Chat',
  'copilot.tabInsights': 'Report',
  'copilot.tabTools': 'Tools',
  'copilot.tabPrivacy': 'Privacy',
  'copilot.chatIntro': 'Ask me anything about your loft: “how is my loft going?”, “which breedings are active?”, “how are the captures?”, “how much did I spend this year?”… I answer with the real data of your account.',
  'copilot.chatPlaceholder': 'Ask your loft…',
  'copilot.privacyNote': 'Your question is never stored: only the detected intent is logged (audit with no personal data).',
  'copilot.quotaLeft': '{n} questions left today',
  'copilot.proGate': 'The copilot is a Pro plan feature. Activate it to ask your loft.',
  'copilot.proGateTitle': 'Pro plan exclusive feature',
  'copilot.upgrade': 'See Pro plan',
  'copilot.netError': 'I could not answer right now — try again in a moment.',
  'copilot.insightsTitle': 'This week’s findings',
  'copilot.insightsError': 'Could not load the weekly report.',
  'copilot.signalCaptures': 'Capture trend',
  'copilot.signalInbreeding': 'Inbreeding',
  'copilot.signalWithdrawal': 'Withdrawals & cabinet',
  'copilot.insightsBotNote': 'This report reaches the Telegram bot every week (Monday 09:00).',
  'copilot.photoTitle': 'Bird photo analysis',
  'copilot.photoDesc': 'Educational review: photo quality for the record and phenotypic notes from the palette.',
  'copilot.photoPick': 'Pick photo',
  'copilot.photoError': 'The photo analysis failed',
  'copilot.crossingTitle': 'Pairing explained',
  'copilot.crossingDesc': 'Pair recommendation with justification (COI, lineage) on top of the pairing planner.',
  'copilot.crossingPlaceholder': 'Type the bird’s name…',
  'copilot.crossingError': 'The pairing explanation failed',
  'copilot.forecastTitle': 'Season forecast',
  'copilot.forecastDesc': 'Statistical projection with intervals — always an estimate, never a promise.',
  'copilot.forecastNoSeasons': 'No seasons yet: create one in Captures to project.',
  'copilot.forecastError': 'The forecast could not be computed',
  'copilot.privacyTitle': 'What data leaves and what does not',
  'copilot.privacy1': 'Answers are built from aggregations of YOUR account (counts, sums, averages) — nothing is sent to external services.',
  'copilot.privacy2': 'Your question is not stored: the audit log keeps only the detected intent, latency and number of records used.',
  'copilot.privacy3': 'The capture point and the rival never appear in the copilot’s answers.',
  'copilot.privacy4': 'The photo analysis runs locally on the server and nothing is persisted: neither the image nor its metrics.',

  // Auctions (P6-2)
  'community.auction.subtitle': 'Timed auctions with anti-sniping',
  'community.auction.proNote': 'Bidding is free — listing is a Pro feature',
  'community.auction.new': 'New auction',
  'community.auction.newDesc': 'List with a starting price and a timed close (1 h to 30 days). Bids in the last 2 minutes extend the close.',
  'community.auction.closesRequired': 'Pick the closing date and time',
  'community.auction.proRequired': 'Listing auctions is a Pro-plan feature',
  'community.auction.created': 'Auction listed',
  'community.auction.titleLabel': 'Title',
  'community.auction.titlePlaceholder': 'Young hen «La Joya»…',
  'community.auction.pigeonLabel': 'Specimen (optional)',
  'community.auction.noPigeon': 'No specimen linked (article)',
  'community.auction.startPriceLabel': 'Starting price',
  'community.auction.closesLabel': 'Close',
  'community.auction.closesNote': 'Between 1 hour and 30 days from now',
  'community.auction.descLabel': 'Description (optional)',
  'community.auction.descPlaceholder': 'Pedigree, results, delivery terms…',
  'community.auction.publish': 'List auction',
  'community.auction.tabOpen': 'Open',
  'community.auction.tabMine': 'Mine',
  'community.auction.tabBidding': 'Bidding',
  'community.auction.emptyOpen': 'No open auctions right now — check back soon',
  'community.auction.emptyMine': 'You have not listed any auction yet',
  'community.auction.emptyBidding': 'You are not bidding on any auction',
  'community.auction.statusOpen': 'Open',
  'community.auction.statusSettled': 'Paid',
  'community.auction.statusUnpaid': 'Unpaid',
  'community.auction.statusClosed': 'Closed',
  'community.auction.statusCancelled': 'Withdrawn',
  'community.auction.unpaidFlag': 'winner did not pay',
  'community.auction.myBid': 'My bid:',
  'community.auction.endsIn': 'ends in',
  'community.auction.ended': 'ended on',
  'community.auction.extendedTimes': '+{n} anti-snipe extensions',
  'community.auction.reputationSeller': 'seller reputation',
  'community.auction.viewPigeon': 'View card',
  'community.auction.winnerLabel': 'Winner',
  'community.auction.bidLabel': 'Your bid',
  'community.auction.minBid': 'Minimum',
  'community.auction.bid': 'Bid',
  'community.auction.snipeNote': 'Bid within the last 2 min: the close extends 2 more minutes so nobody snipes at the bell.',
  'community.auction.snipeExtended': 'Bid accepted — close extended 2 min (anti-sniping)!',
  'community.auction.bidPlaced': 'Bid placed',
  'community.auction.bidError': 'The bid was not accepted',
  'community.auction.sellerZone': 'Seller controls',
  'community.auction.cancel': 'Withdraw auction',
  'community.auction.cancelled': 'Auction withdrawn',
  'community.auction.confirmPaid': 'Confirm payment',
  'community.auction.settled': 'Payment confirmed — ratings unlocked',
  'community.auction.markUnpaid': 'Unpaid',
  'community.auction.unpaidMarked': 'Unpaid record registered',
  'community.auction.historyLabel': 'Bid history',
  'community.auction.noBids': 'No bids yet',
  'community.auction.snipeFooter': 'Anti-snipe: a bid with ≤ 2 min left extends 2 min (transparent per auction)',

  // Reputation (P6-3)
  'community.rating.title': 'Rate the counterpart',
  'community.rating.placeholder': 'How was the deal? (optional)',
  'community.rating.submit': 'Send rating',
  'community.rating.thanks': 'Thanks! Your rating strengthens the marketplace',
  'community.rating.alreadyRated': 'You already rated this auction',

  // Lost alerts (P6-5)
  'community.sebusca.subtitle': 'Lost pigeon alerts by zone',
  'community.sebusca.new': 'Post «wanted» alert',
  'community.sebusca.newDesc': 'Community alert by zone: ring or color, zone and last seen. Never coordinates.',
  'community.sebusca.created': 'Alert posted — visible to the whole community',
  'community.sebusca.quota': 'Free limit: 2 active alerts (finding or withdrawing frees the slot)',
  'community.sebusca.found': 'The pigeon is back! Alert closed',
  'community.sebusca.cancelled': 'Alert withdrawn',
  'community.sebusca.empty': 'No active alerts — the community stands by',
  'community.sebusca.by': 'By',
  'community.sebusca.you': 'you',
  'community.sebusca.lastSeen': 'seen on',
  'community.sebusca.markFound': 'Found!',
  'community.sebusca.withdraw': 'Withdraw',
  'community.sebusca.mine': 'My alerts',
  'community.sebusca.noRing': 'Pigeon',
  'community.sebusca.statusActive': 'Active',
  'community.sebusca.statusFound': 'Found',
  'community.sebusca.statusCancelled': 'Withdrawn',
  'community.sebusca.pigeonLabel': 'Registered specimen (optional)',
  'community.sebusca.noPigeon': 'Not registered in my loft',
  'community.sebusca.ringLabel': 'Ring',
  'community.sebusca.colorLabel': 'Color/plumage',
  'community.sebusca.zoneLabel': 'Zone where it was lost',
  'community.sebusca.zonePlaceholder': 'E.g.: Kohly district, Havana',
  'community.sebusca.zoneNote': 'Zone as text — the capture point is never published',
  'community.sebusca.lastSeenLabel': 'Last seen (optional)',
  'community.sebusca.notesLabel': 'Notes (optional)',
  'community.sebusca.publish': 'Post alert',

  // Public profile (P6-1) + share card (P6-6)
  'community.profile.yours': 'Your public profile',
  'community.profile.saved': 'Profile updated',
  'community.profile.created': 'Public profile created! Your page lives at /loft/',
  'community.profile.proRequired': 'The loft public profile is a Pro-plan feature',
  'community.profile.removed': 'Public profile removed',
  'community.profile.shareTitle': 'Card to show off',
  'community.profile.shareNote': 'Share your public page with cover, featured birds and season — it previews in the chat.',
  'community.profile.shareText': '🐤 {name} — public loft profile on PalomaGest:\n{url}',
  'community.profile.copied': 'Link copied',
  'community.profile.copy': 'Copy',
  'community.profile.remove': 'Remove public profile',
  'community.profile.noneTitle': 'Show off your loft',
  'community.profile.noneDesc': 'Opt-in public page /loft/your-loft with cover, featured birds, season and badges. Pro feature.',
  'community.profile.create': 'Create my public page',
  'community.profile.editTitle': 'Edit public profile',
  'community.profile.createTitle': 'Create public profile',
  'community.profile.editDesc': 'Change the intro, featured birds and which stats are published.',
  'community.profile.createDesc': 'Pick the public name and bio of your /loft/[slug] page.',
  'community.profile.nameLabel': 'Loft public name',
  'community.profile.nameNote': 'The public slug derives from the name (e.g. «Sky Loft» → sky-loft)',
  'community.profile.bioLabel': 'Public bio (optional)',
  'community.profile.featuredLabel': 'Featured birds (max 6)',
  'community.profile.featuredNote': 'The ones you want on the cover — yours and alive',
  'community.profile.statsLabel': 'Season stats',
  'community.profile.statsNote': 'Rounds, captures and top speed on the public page',
  'community.profile.save': 'Save changes',
  'community.profile.publish': 'Create page',
  'community.profile.removeConfirmTitle': 'Remove your public profile?',
  'community.profile.removeConfirmDesc': 'The /loft/[slug] page disappears instantly. Your loft data is NOT touched.',

  // Badges (P6-7)
  'community.badges.title': 'Badges',
  'community.badges.evaluate': 'Check milestones',
  'community.badges.newEarned': '{n} new badge(s) unlocked!',
  'community.badges.noNew': 'No new badges for now — keep using the app',
  'community.badges.empty': 'No badges yet — check your milestones and start with bronze',
  'community.badges.new': 'New',
  'community.badges.earned': 'Earned on',
  'community.badges.progressTitle': 'Progress to the next milestone',
  'community.badges.maxTier': 'max reached',
  'community.badges.diamondDone': 'Diamond earned in this category',
  'community.badges.catPalomar': 'Loft',
  'community.badges.catCapturas': 'Racing',
  'community.badges.catPedigri': 'Pedigree',
  'community.badges.catSalud': 'Health',
  'community.badges.catCompeticion': 'Competition',

  // ============================================
  // V5 Fase H (plan V5 §5 P7): telemetry, API v1 and CSV keys.
  // ============================================
  // — Telemetry (Captures) —
  'telemetry.title': 'Telemetry',
  'telemetry.subtitle': 'GPS tracks from your races (GPX/KML)',
  'telemetry.newTrack': 'Import track',
  'telemetry.name': 'Track name',
  'telemetry.file': 'File',
  'telemetry.filePlaceholder': 'Pick the GPX/KML from your watch',
  'telemetry.import': 'Import',
  'telemetry.importing': 'Importing…',
  'telemetry.imported': 'Track imported',
  'telemetry.empty': 'No tracks yet — import your watch GPX and summarize the race',
  'telemetry.onlineOnly': 'Track imports need a connection (declared online feature)',
  'telemetry.points': '{n} points',
  'telemetry.download': 'Download original',
  'telemetry.delete': 'Delete',
  'telemetry.deleteConfirm': 'Delete track «{name}»? Your captures are not touched.',
  'telemetry.deleted': 'Track deleted',
  'telemetry.freeHint': 'Free plan: 2 tracks — deleting frees the slot',
  'telemetry.invalidFile': 'The file does not carry a valid track',

  // — API tokens (Settings → System) —
  'tokens.title': 'API & integrations',
  'tokens.subtitle': 'Access tokens for API v1 (Pro plan)',
  'tokens.create': 'New token',
  'tokens.name': 'Token name',
  'tokens.namePlaceholder': 'e.g. “Club script”',
  'tokens.createdTitle': 'Token created — copy it NOW',
  'tokens.createdDesc': 'This token will NOT be shown again. Copy it and store it with your passwords.',
  'tokens.copy': 'Copy',
  'tokens.copied': 'Copied',
  'tokens.use': '{n} requests',
  'tokens.neverUsed': 'Never used',
  'tokens.revoked': 'Revoked',
  'tokens.revoke': 'Revoke',
  'tokens.revokeConfirm': 'Revoke “{name}”? Scripts using it stop working instantly.',
  'tokens.revokedToast': 'Token revoked',
  'tokens.empty': 'No tokens — create one to connect your scripts with your data',
  'tokens.proGate': 'API v1 is a Pro plan feature',
  'tokens.maxReached': 'You already have 5 active tokens — revoke one to create another',
  'tokens.docsHint': 'Usage guide: docs/API-V1.md in the repository',

  // — CSV export (Settings → System) —
  'csv.title': 'Export to spreadsheet',
  'csv.pigeons': 'Pigeons CSV',
  'csv.captures': 'Captures CSV',
  'csv.hint': 'Download your pigeons or captures as CSV for Excel (“;” separator, UTF-8)',

};

/** Mapa de diccionarios por idioma. */
const DICTIONARIES: Record<Locale, Record<string, string>> = {
  es: DICTIONARY_ES,
  en: DICTIONARY_EN,
};

// ============================================
// FUNCIÓN DE TRADUCCIÓN (PURA)
// ============================================
/**
 * Traduce una clave al idioma dado. Reglas de seguridad (plan V5:
 * «ninguna función nueva rompe datos v4» — aplicado a la UI):
 *   - clave existente en el diccionario del idioma → traducción
 *   - clave que solo existe en ES (módulo aún no bilingüizado) → ES
 *   - clave desconocida en ambos → la propia clave (depurable en
 *     pruebas, visible en vez de un hueco vacío en producción)
 */
export function t(locale: Locale, key: string): string {
  const dict = DICTIONARIES[isLocale(locale) ? locale : 'es'];
  const value = dict[key] ?? DICTIONARY_ES[key];
  return value ?? key;
}

/**
 * Interpolación simple de {placeholders}: t('team.collaborating', {name})
 * → 'Colaborando en el palomar de {name}' con {name} sustituido.
 * Placeholders sin valor se conservan tal cual (depurables).
 */
export function interpolate(template: string, params?: Record<string, string>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, token: string) => {
    const value = params[token];
    return value !== undefined ? value : match;
  });
}

// ============================================
// RESOLUCIÓN DEL IDIOMA INICIAL
// ============================================
/**
 * Resuelve el idioma inicial leyendo localStorage. Directriz del
 * plan V5: SOLO selección manual persistida — si el valor guardado no
 * es válido (o no hay valor) se devuelve 'es'; jamás se consulta el
 * idioma del dispositivo (navigator.language NO se lee: esa es
 * precisamente la deuda de backlog F9 que este diseño corrige).
 *
 * Recibe `storage` inyectado (localStorage real en el cliente;
 * un stub en pruebas) para mantener la función pura y testeable.
 */
export function resolveInitialLocale(storage: {
  getItem(key: string): string | null;
}): Locale {
  try {
    const raw = storage.getItem(LOCALE_STORAGE_KEY);
    if (raw === null) return 'es';
    // El valor se persiste como JSON («"es"») por el middleware persist
    // de Zustand; toleramos también texto plano por si un futuro bloque
    // cambia de mecanismo de persistencia.
    const parsed = raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
    return isLocale(parsed) ? parsed : 'es';
  } catch {
    // localStorage inaccesible (modo privado de un webview, etc.) → ES
    return 'es';
  }
}
