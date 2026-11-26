// ============================================
// SISTEMA DE VERSIONES - PalomaGest
// ============================================
// Este archivo es la FUENTE DE VERDAD de la versión de la app.
// Debe actualizarse en cada release con:
// - VERSION: nuevo número de versión
// - CHANGELOG: array de cambios de esa versión
//
// El componente UpdateDialog compara la versión del cliente
// con la del servidor (this file compiled) y muestra el dialog
// de actualización si hay una versión más nueva.
// ============================================

export const APP_VERSION = '4.4.0';

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  changes: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '4.4.0',
    date: '2026-11-26',
    title: 'La ficha del ejemplar se comparte sola: enlace público con QR, pedigree, estadísticas y galería',
    changes: [
      '🔗 Enlace público de la ficha (/p/código): actívalo desde «Exportar / Compartir» y cualquiera la ve en la web sin instalar nada — desactívalo cuando quieras cortar el acceso',
      '🔳 El PDF ahora lleva un QR a la versión digital: escanea la ficha impresa y salta a la siempre actualizada',
      '🧬 Pedigree visual de 3 generaciones (abuelos → padres → ejemplar) en el perfil, navegable, y también impreso en el PDF',
      '📊 Estadísticas reproductivas en la pestaña Cría: cruces, pichones, promedio por camada y tasa de éxito',
      '⚠️ Aviso de consanguinidad al elegir pareja: la app detecta hermanos, medios hermanos, primos o ascendientes directos y te muestra los ancestros comunes (informa, no bloquea)',
      '🖼️ Galería de hasta 12 fotos por ejemplar con vista ampliada',
    ],
  },
  {
    version: '4.3.19',
    date: '2026-11-26',
    title: 'Cierre de los hallazgos de la 5ª verificación externa (P0-2 y compañía)',
    changes: [
      '💳 CORREGIDO el reclamo de pagos QvaPay y Telegram Stars: el SQL usaba columnas inexistentes y omitía el id — el cobro se realizaba pero la licencia Pro no llegaba a entregarse',
      '♻️ Los respaldos ya no pierden la anilla al restaurarse (ringNumber entra al import, esquema v3, retrocompatible)',
      '🔎 La lista de palomas devuelve y busca por No. de Anilla; el servidor valida longitud (≤ 40) en el alta y la edición',
      '📊 Las estadísticas mensuales ya no cuentan registros borrados (capturas, cruces, tratamientos y transacciones con deletedAt)',
      '📉 Las bajas por DELETE directo y por sincronización registran su fecha: los cierres mensuales dejan de contarlas como activas',
      '🔐 El código de exportación tiene rate limit (5 por 10 min) y documentación honesta: es confirmación de presencia en pantalla, no reautenticación',
    ],
  },
  {
    version: '4.3.18',
    date: '2026-11-26',
    title: 'Ficha PDF del perfil y compartir por WhatsApp/Telegram',
    changes: [
      '📄 Nuevo botón «Exportar / Compartir» en el perfil: la ficha del ejemplar sale de la app en un toque',
      '📕 PDF profesional A4 generado en tu dispositivo (sin servidor, funciona sin conexión): foto, genealogía, historial de cría, salud, capturas, observaciones y resumen numérico',
      '📤 Comparte el PDF directo a WhatsApp o Telegram desde el menú del sistema, o envíalo como mensaje de texto',
      '📋 También puedes copiar el resumen del perfil al portapapeles',
    ],
  },
  {
    version: '4.3.17',
    date: '2026-11-25',
    title: 'Madre y padre editables desde el perfil de la paloma',
    changes: [
      '🧬 Editar Perfil (pestaña General): campos nuevos «Ascendencia Paterna (♂ Padre)» y «Ascendencia Materna (♀ Madre)» — se vinculan con búsqueda (machos activos para el padre, hembras activas para la madre) o se desvinculan con el botón ✕',
      '🔗 Exclusiones preventivas al elegir: la propia paloma y el otro progenitor ya seleccionado (la API ya rechazaba ser su propio padre/madre y padre = madre)',
      '📴 Guardado online y offline: sin red el cambio queda encolado y la tarjeta de Genealogía se refleja al instante; la lista de candidatos se carga cache-first',
    ],
  },
  {
    version: '4.3.16',
    date: '2026-11-25',
    title: 'Logo perfectamente redondo en todas las plataformas',
    changes: [
      '⭕ El icono oficial es ahora un círculo perfecto en todos lados: ya no se ve el logo redondo dentro de un contenedor semirredondo',
      '📱 Iconos PWA y navegador regenerados con recorte circular real (favicon, apple-touch, icono de instalación, maskable): el círculo llena todo el lienzo, sin relleno blanco en las esquinas',
      '🖼️ Contenedores de la UI ahora circulares en las 6 pantallas que muestran el logo: splash, onboarding, login, crear cuenta, rail lateral y landing',
      '🎨 logo.svg actualizado a contenedor circular (antes rectángulo con esquinas redondeadas)',
    ],
  },
  {
    version: '4.3.15',
    date: '2026-11-25',
    title: 'No. de Anilla opcional en el registro de palomas',
    changes: [
      '🏷️ Nueva paloma: campo "No. de Anilla" opcional justo debajo del nombre — visible también al editar el perfil',
      '🔎 La anilla aparece en la pestaña General del perfil de la paloma, junto a sus datos principales',
    ],
  },
  {
    version: '4.3.11',
    date: '2026-11-24',
    title: 'Logo del palomar sin deformación',
    changes: [
      '🖼️ El logo del palomar se recorta centrado en los avatares (rail web, drawer, barra inferior) — antes una imagen horizontal se veía aplastada/deformada',
      '✅ Las fotos de palomas no se ven afectadas: ya usaban recorte centrado',
    ],
  },
  {
    version: '4.3.10',
    date: '2026-11-24',
    title: 'Borrar Todo el Palomar conserva cuenta y licencia',
    changes: [
      '🛡️ Al borrar todo el palomar ya NO se elimina tu cuenta ni tu licencia premium: la licencia activa se conserva con su fecha de vencimiento',
      '⏳ El tiempo de prueba ya consumido se mantiene: borrar el palomar no re-activa el trial',
      '🗑️ Se borran solo los datos del palomar: palomas, crías, capturas, tratamientos y movimientos',
    ],
  },
  {
    version: '4.3.9',
    date: '2026-11-24',
    title: 'Login y registro centrados en escritorio',
    changes: [
      '🖥️ Corregido el mismo descentrado del v4.3.8 en la pantalla de autenticación web: la tarjeta de login quedaba ~100px a la derecha del centro real (medido a 1920px)',
      '📐 El hueco de 220px del rail lateral ya solo existe cuando el rail está montado; login, registro y loft-setup quedan centrados con márgenes simétricos',
    ],
  },
  {
    version: '4.3.8',
    date: '2026-11-24',
    title: 'Landing centrado y a todo el ancho en escritorio',
    changes: [
      '🖥️ Corregido el landing en navegador/escritorio: heredaba el hueco de 220px del rail lateral de escritorio aunque en esa pantalla no se monta ningún rail — el contenido quedaba descentrado ~100px y con huecos laterales enormes',
      '📐 El contenedor del landing ahora es simétrico (sin hueco de rail) y llega a 1400px de ancho; las secciones internas (features, capturas, precios, FAQ, CTA) ensanchadas para aprovechar el espacio',
      '🧭 El rail lateral de escritorio ya no se monta en el landing (página pública de marketing, no el shell de la app)',
    ],
  },
  {
    version: '4.3.7',
    date: '2026-11-23',
    title: 'Adiós al bucle de autenticación en la mini-app de Telegram',
    changes: [
      '🔁 Corregido el bucle de autenticación tras el registro: un usuario YA registrado que abriera la mini-app en un webview sin el puente nativo de Telegram (CDN de telegram.org bloqueado o intermitente) caía SIEMPRE a la pantalla de identidad en vez del inicio — ahora el usuario se lee de la propia initData firmada',
      '📡 En esos webviews las llamadas a la API tampoco llevaban la cabecera de Telegram (salían como navegador anónimo y devolvían 401): el canal se detecta por la initData de la URL y la cabecera se envía siempre',
      '🧪 6 tests de regresión para la lectura robusta de initData',
    ],
  },
  {
    version: '4.3.6',
    date: '2026-11-23',
    title: 'Landing ajustado a cada plataforma',
    changes: [
      '📱 El landing se adapta a dónde corre: en las mini-apps de Telegram y QvaPay ya no se ofrece descargar el APK (no es aplicable ahí) ni el login de escritorio — «Ya tengo cuenta» lleva directo al alta, que la propia plataforma autentica',
      '📐 Tipografía y espaciado responsivos: título del héroe y encabezados de sección más pequeños en pantallas de 360–390px, secciones con padding compacto en móvil y estadísticas con separación adaptativa',
      '🧭 La detección de plataforma usa el mismo patrón sin-parpadeo del resto de la app (useSyncExternalStore), sin estados duplicados ni desfases de hidratación',
    ],
  },
  {
    version: '4.3.5',
    date: '2026-11-23',
    title: 'Bloque 3 de auditoría: el canje de puntos existe de verdad, glow neón arreglado y menos peso',
    changes: [
      '🎁 EL canje de puntos por licencia ya funciona: el botón "Canjear 1 año de licencia" (500 pts) está en la pestaña Puntos y el descuento + activación son atómicos en una transacción (dos canjes simultáneos no pueden gastar el mismo saldo). Prometido desde v3.5.0, hoy es real',
      '✨ Arreglado el glow neón "invisible": 18 estilos con oklch mal formado (paréntesis extra) que el navegador descartaba silenciosamente — menú lateral, tarjetas de paloma, tratamientos, perfil y onboarding recuperan sus efectos de color',
      '📊 El resumen financiero se calcula con agregados SQL en vez de cargar todo el historial en memoria (grupos por tipo/categoría, no filas)',
      '🖼️ Borrar imágenes acepta el publicId directo (las URLs transformadas de Cloudinary no siempre casaban con el parser)',
      '🏆 Los resultados de competiciones validan que el usuario y la paloma existen y que la paloma pertenece a ese usuario (antes los puntos podían premiar IDs huérfanos)',
      '⚙️ reactStrictMode activado en desarrollo (detecta efectos duplicados; producción no cambia) y pool de conexiones a la BD reducido de 10 a 5 por instancia serverless',
      '🧹 Dependencias muertas eliminadas: next-intl, bcryptjs, input-otp, @tanstack/react-query y el wrapper inerte de Statsig (instalación más ligera)',
      '🏛️ El logo del palomar se guarda en el perfil en la misma acción de subirlo (antes quedaba huérfano hasta pulsar Guardar)',
    ],
  },
  {
    version: '4.3.4',
    date: '2026-11-23',
    title: 'Bloque 2 de auditoría: UI honesta y notificaciones que dicen la verdad',
    changes: [
      '📊 Tendencias REALES en estadísticas: "Capturas Mes" compara contra el mes anterior (nuevo dato del servidor) y "Balance Neto" usa la serie mensual real; "Población" y "Tasa de Éxito" muestran su valor sin badge inventado (antes: +12%, +3%, -2% y +25% hardcodeados)',
      '🔔 "Forzar Sync de Notificaciones" del Panel Admin ahora llama de verdad al procesador del servidor (antes solo vaciaba la cola offline local y jamás enviaba nada por Telegram) y el resumen reporta enviadas/fallidas/pendientes reales',
      '🔔 Notificaciones: el Header consulta un endpoint ligero de contador (antes traía 50 notificaciones completas para pintar un punto) y pausa el polling con la pestaña oculta; un fallo de red en el feed muestra error con botón Reintentar en vez de "Silencio Absoluto"',
      '🎟️ Activar una clave de regalo usa la fecha de expiración REAL del servidor (antes asumía siempre "hoy + 1 año": renovaciones y regalos mostraban la fecha equivocada)',
      '💊 El KPI "Éxito" de tratamientos solo cuenta ciclos TERMINADOS (antes contaba también los programados a futuro)',
      '🥚 El contador de huevos se etiqueta como estimación (≈2 por nidada en puesta/incubación)',
      '🏆 Cambiar rápido de período en rankings ya no puede pintar la clasificación del período anterior (descarte de respuestas vencidas)',
      '🛠️ Corregido el error de lint que rompía el CI desde v4.3.1 (setState síncrono en el arranque de Estadísticas)',
    ],
  },
  {
    version: '4.3.3',
    date: '2026-11-23',
    title: 'Bloque 1 de auditoría: integridad offline, export seguro, CORS y rate limiting real',
    changes: [
      '📴 Sin IndexedDB (modo privado, cuota llena) la app ya NO miente con "guardado offline": encolar una operación ahora falla con un error visible y online intenta la entrega directa (antes la operación se perdía en silencio)',
      '🐦 Dar de baja una paloma sin conexión ya no la hace "desaparecer y reaparecer": el espejo local marca la baja como el servidor (INACTIVE), consistente con el flujo online',
      '💾 Respaldos más seguros y con versión de esquema: el export ya no incluye la clave de licencia ni referencias de cobros, limita notificaciones (500) e historial (1000), y marca schemaVersion; el import rechaza respaldos de esquemas futuros con mensaje claro',
      '🖼️ Subida de imágenes endurecida: se verifican los magic bytes del contenido (un SVG o archivo renombrado ya no pasa por "jpeg") y las dimensiones reales (máx. 40MP contra bombas de descompresión)',
      '🛡️ CORS restrictivo: la API ya no responde Access-Control-Allow-Origin * a cualquier web — allowlist de las plataformas reales (APK, dominio propio, previews, Telegram, QvaPay, dev), ampliable con la variable CORS_EXTRA_ORIGINS',
      '⏱️ Rate limiting persistido en base de datos para los endpoints sensibles (login Google/QvaPay, setup, vinculación de escritorio, validación de licencias): el conteo ya no se bypassea con varias instancias del servidor; si la BD no responde, degrada a memoria (nunca bloquea de más)',
      '🚀 v4.3.2 (hotfix, incluido): cron de notificaciones de Vercel vuelto a diario — el cada-15-min rompía el plan Hobby y dejó todos los builds en ERROR; GitHub Actions mantiene la cadencia de 15 min',
    ],
  },
  {
    version: '4.3.1',
    date: '2026-11-23',
    title: 'Auditoría externa: integridad de datos, pagos atómicos y honestidad de la UI',
    changes: [
      '💾 Importación de respaldos arreglada: las crías se importan con sus padres REMAPEADOS (antes todas fallaban en silencio y el respaldo decía "exitoso"); import transaccional, con límite de tamaño y reporte de errores real',
      '🔄 Sync: el cursor de descarga ya no salta filas cuando un lote se corta; las operaciones offline se encolan ANTES de tocar el espejo local (un crash ya no pierde la operación)',
      '💳 Pagos: la re-validación de una clave ya no "renueva" la licencia gratis; los webhooks de QvaPay/Stars otorgan la licencia o liberan el reclamo (nunca cobran sin activar); el pre-checkout de Stars valida el importe ANTES de cobrar',
      '🐣 Registro de pichones y compra/venta atómicos (transacciones de BD): sin palomas huérfanas ni bajas sin registro contable por fallos a mitad',
      '🏅 Rankings: el premio mensual/anual ya no colisiona entre periodos (todos los meses devolvían "ya premiado")',
      '🩺 Tratamientos: chequeo de duplicados dentro de la transacción (sin carreras) y tratamientos de todo el palomar también controlados',
      '🛡️ Seguridad: el mercado ya no expone el Telegram del vendedor; las capturas offline validan la propiedad de la paloma cazadora; las tumbas de limpieza ya no se leen/editan; el logout borra el espejo local',
      '🖥️ UI honesta: "Recuperar Paloma" ahora llama de verdad al servidor; insignia de notificaciones real; CSS roto del menú (oklch) corregido; KPIs del palomar sobre el total real; validación de padres adoptivos por sexo',
      '⚙️ Calendario con meses válidos, búsqueda case-insensitive real, cron de notificaciones cada 15 min como se documenta',
      '🧪 Suite ampliada a 515 tests automáticos (+34: gate de entrega QvaPay, export sin tumbas, pre-checkout)',
    ],
  },
  {
    version: '4.3.0',
    date: '2026-11-16',
    title: 'Dashboard honesto: actividad real, KPIs clicables y avisos de eclosión',
    changes: [
      '📊 Actividad Reciente REAL: feed cronológico con lo último del palomar (palomas, crías, tratamientos, capturas y compras/ventas) con tiempos reales — "hace 12 min", "ayer", "anteayer" — antes era una simulación con fechas inventadas',
      '🥚 Avisos de eclosión: el KPI "En Cría" avisa cuántas eclosiones se esperan esta semana y marca en ámbar las atrasadas ("la fecha esperada ya pasó — ¿nacieron?")',
      '👆 KPIs clicables: cada tarjeta del Resumen Global lleva directo a su módulo (Palomas → Mi Palomar, En Cría → Cría, Salud → Tratamientos, Capturas → Capturas)',
      '💊 KPI "Salud" honesto: ahora cuenta los tratamientos VIGENTES hoy (antes contaba los creados en 30 días, sumando tratamientos ya terminados)',
      '📴 Sin conexión: si la red falla, el dashboard lo dice claro y ofrece un botón Reintentar (antes mostraba "registra tu primera paloma" aunque el palomar estuviera lleno)',
      '✏️ Corregida la errata "reproducciónes" y el plural en los mensajes del Insight; el sello PRIME solo se muestra con licencia activa',
      '🔔 El acceso a la suscripción usa un icono de corona honesto — antes era una campana con punto rojo falso de "notificaciones sin leer"',
      '🧪 Suite ampliada a 481 tests automáticos (+25: feed de actividad, KPIs y tiempos relativos)',
    ],
  },
  {
    version: '4.2.0',
    date: '2026-09-07',
    title: 'Login simplificado (Google + Telegram), fix del cuelgue de Google y auditoría completa',
    changes: [
      '🔐 Login simplificado: SOLO Google y Telegram — eliminado el registro por correo (básico y sin verificación de email)',
      '🔁 FIX Google: el login ya no se cuelga tras el consentimiento — nuevo flujo de redirección completa (sin popups) que funciona igual en web, PWA y la APK',
      '📱 La APK recupera la sesión tras el login con Google automáticamente (deep link interno) — antes quedabas atrapado en la versión web',
      '🛡️ Auditoría exhaustiva de todas las capas: 1 crítico + 9 bugs de alto impacto corregidos (documentados en docs/auditoria-v4.2.0.md)',
      '🗑️ FIX crítico: un usuario ya no puede borrar imágenes de otros usuarios (aislamiento por carpeta en Cloudinary)',
      '📴 FIX crítico: el trabajo offline ya NO se pierde al expirar la sesión — la cola de sincronización sobrevive al re-login',
      '📋 FIX catálogos offline: las listas (colores, razas, clima…) ahora se leen del espejo local correctamente tras el primer sync (bug de dominio de claves)',
      '📅 FIX calendario offline: los días de tratamiento coinciden exactamente con el servidor en cualquier zona horaria (incluida Cuba)',
      '👻 FIX tumbas: tratamientos y reproducciones borrados sin conexión ya NO reaparecen en las vistas online',
      '🐣 FIX regla de negocio: máximo 3 pichones por reproducción también por la vía online (antes solo la offline la respetaba)',
      '🏆 FIX puntos: re-subir resultados de una competición ya NO re-otorga los puntos de premio (y los rankings no cuentan capturas borradas)',
      '🤖 MiniApp de Telegram: arranque corregido (script oficial cargado antes de hidratar — ya se expande, aplica tema y muestra el drawer desde el primer segundo)',
      '💳 Pagos con Stars idempotentes: un reintento del webhook ya no extiende la licencia otro año',
      '🧪 Suite ampliada a 182 tests automáticos (+24 de regresión de esta auditoría)',
    ],
  },
  {
    version: '4.1.0',
    date: '2026-09-07',
    title: 'Modo Offline para los contornos: catálogos, calendario, competiciones y mercado (Fases C1–C4)',
    changes: [
      '🪶 Catálogos y perfil offline (Fase C1): colores, razas, clima, categorías y vademécum se consultan y editan SIN red — se sincronizan al reconectar (ops idempotentes, sin duplicados)',
      '🧙 Onboarding 100% offline: una cuenta nueva sin datos móviles completa el asistente entero, incluidas las listas base del palomar (FIX: el wizard enviaba `listType` en vez de `type`)',
      '📅 Calendario de tratamientos offline (Fase C2): el calendario mensual de dosis se calcula en el dispositivo (misma lógica que el servidor) y abre al instante sin conexión',
      '🏥 Retirar paciente de un tratamiento (Fase C3): botón "Retirar paciente" en la ficha médica, con historial y réplica multi-dispositivo por sync delta',
      '🏆 Competiciones y Mercado en lectura offline (Fase C4): rankings, publicaciones y puntos desde caché de 24 h con aviso "Datos de hace Xh" — las escrituras siguen validándose en el servidor',
      '🪪 Editar el perfil del palomar (nombre, ubicación, logo) sin conexión, con aviso de guardado offline',
      '🧪 Suite de tests ampliada a 158 comprobaciones automáticas (+22) — tsc y ESLint limpios',
    ],
  },
  {
    version: '4.0.0',
    date: '2026-09-06',
    title: 'Nueva generación: flujo Cuenta → Palomar y navegación sin drawer en web',
    changes: [
      '🚀 NUEVO flujo de alta: "Empezar Gratis" crea primero la cuenta (correo, Google o Telegram) y DESPUÉS configura el palomar — adiós al "Acceso denegado, abre desde Telegram"',
      '🖼️ El logo del palomar ahora lo ELIGE el usuario (galería/cámara) en el paso de configuración y en Configuración — la foto de Telegram ya no lo sobrescribe en cada sesión',
      '🧭 Web y PWA sin menú lateral: barra inferior FLOTANTE con 5 destinos + hoja "Más" (Estadísticas, Competiciones, Compra-Venta, Configuración, Licencia, tu perfil y Cerrar sesión)',
      '📱 La APK y la MiniApp de Telegram conservan su drawer clásico — cada plataforma con su mejor navegación',
      '🎯 Landing renovado: icono oficial centrado sobre el badge de versión y CTAs del nuevo flujo',
      '⚙️ Módulo Configuración reorganizado: listas con color e icono propio por tipo (colores, razas, clima, categorías), contadores y diálogo de reinicio siempre visible',
      '👑 Administración por correo: tu email (reidelalcantarac@gmail.com) también abre el Panel Admin además del ID de Telegram',
      '📋 Offline auditado y documentado por fases (docs/offline-fases-restantes.md): 5 entidades completas + plan C1-C5 para catálogos, calendario y sociales',
    ],
  },
  {
    version: '3.10.0',
    date: '2026-09-06',
    title: 'Cuentas con Google + edición de capturas sin conexión',
    changes: [
      '🔐 Nueva opción "Continuar con Google" en el login: crea tu cuenta o entra con un toque, sin contraseñas',
      '🔗 Si ya tenías cuenta con email, Google se vincula automáticamente (conservas tu contraseña: ambos accesos funcionan)',
      '✏️ Edita capturas sin conexión: nombre, anilla, color, sexo, raza, fecha, hora, clima y observaciones se corrigen en campo',
      '🗑️ Elimina capturas offline con confirmación — el borrado se sincroniza y se propaga a tus otros dispositivos',
      '📊 El historial de éxitos por palomo ahora abre instantáneo desde la copia local (estadísticas y gráfico incluidos)',
      '🛡️ Login con Google verificado 100% en servidor (firma, audiencia y email verificado) con las mismas sesiones revocables',
    ],
  },
  {
    version: '3.9.0',
    date: '2026-09-06',
    title: 'Modo Offline COMPLETO: Tratamientos, Reproducción y Finanzas sin conexión',
    changes: [
      '💊 Salud: consulta e inicia tratamientos sin conexión (con pacientes específicos o todo el palomar) y cierra ciclos clínicos offline',
      '❤️ Reproducción: registra cruces, evoluciona fases, marca fallidas y anota nacimientos de pichones sin datos móviles',
      '💰 Finanzas: compras y ventas de palomas/artículos offline, con balance e ingresos calculados en el dispositivo',
      '📊 Todos los módulos se consultan sin conexión (copia local en el dispositivo) y se sincronizan solos al reconectar',
      '🛡️ Las reglas de negocio se validan en el servidor al sincronizar (estados de reproducción, duplicados de tratamiento, máx. 3 pichones)',
      '🔄 Compra/venta de paloma offline en dos pasos garantizados (paloma + transacción) sin perder la integridad del palomar',
    ],
  },
  {
    version: '3.8.0',
    date: '2026-09-06',
    title: 'Modo Offline: tus datos sin conexión + sync automática',
    changes: [
      '📴 Modo offline real: palomas y capturas se consultan sin datos móviles (copia local en el dispositivo)',
      '📝 Registra palomas y capturas en el campo sin conexión — se sincronizan solas al reconectar',
      '🔄 Sincronización bidireccional automática: al abrir la app, al recuperar la red y al volver a primer plano',
      '✏️ Editar perfil y dar de baja también funciona offline',
      '📊 Nuevo panel de sincronización en Configuración: estado, cambios pendientes y botón "Sincronizar ahora"',
      '🛡️ Operaciones idempotentes: si la conexión se corta a mitad de sincronización, nada se duplica',
    ],
  },
  {
    version: '3.7.0',
    date: '2026-09-05',
    title: 'Auditoría de seguridad completa + estabilidad y rendimiento',
    changes: [
      '🔒 Auditoría de seguridad en 5 fases: todas las rutas API exigen sesión válida (cerrados accesos sin autenticación y filtrados entre usuarios)',
      '🛡️ Protección anti fuerza bruta en el login y límite global de 300 peticiones/minuto contra abusos',
      '🎫 Sesiones revocables: los tokens quedan invalidados al cambiar la contraseña o cerrar sesión',
      '🌐 8 cabeceras de seguridad y aislamiento cross-origin (CSP, HSTS, COOP/CORP) en toda la app',
      '👁️ Monitorización de errores con Sentry: cualquier fallo se detecta y corrige antes',
      '📱 FIX MiniApp de Telegram: desbloqueados recursos web que degradaban la app (expansión, tema y datos nativos)',
      '⚡ Base de datos migrada a Prisma 7 (motor liviano sin Rust): consultas más rápidas y deployments más ágiles',
      '🧹 26 correcciones de renderizado y estado de React: interfaz más fluida, menos cargas duplicadas',
      '📦 Dependencias actualizadas y auditadas: 0 vulnerabilidades conocidas en producción',
      '🧪 Suite de tests renovada (Vitest 5): 100 comprobaciones automáticas en cada release',
    ],
  },
  {
    version: '3.6.2',
    date: '2026-09-01',
    title: 'Botón de retroceso de Android',
    changes: [
      '↩️ FIX Android: el botón de retroceso del sistema ya no cierra la app — retrocede a la pantalla anterior (palomas, capturas, tratamientos, reproducción, formularios, etc.)',
      '🗂️ Si el menú lateral está abierto, el botón de retroceso lo cierra primero',
      '🚪 En la pantalla principal, doble pulsación de retroceso para salir (con aviso, para evitar salidas accidentales)'
    ],
  },
  {
    version: '3.6.1',
    date: '2026-09-01',
    title: 'Fixes Android: capturas, perfil de paloma e icono unificado',
    changes: [
      '🎯 FIX: el detalle de capturas por palomo mostraba "Registro no encontrado" en la APK Android (la petición no enviaba el JWT ni usaba la URL del backend) — ahora abre el Historial de Éxitos correctamente',
      '💊 FIX preventivo: mismo fallo corregido en el detalle de tratamientos (Salud) y en el registro desde Telegram',
      '🪪 FIX: en el perfil de la paloma los chips de rol y estado (p. ej. "Captura · Activado") ya no quedan cortados debajo de las tarjetas de Raza y Color en pantallas Android',
      '🐦 El logo de la web, la PWA y la MiniApp de Telegram ahora es el mismo icono oficial de la app Android (splash, landing, login, onboarding y registro)',
      '🏷️ El badge de la landing muestra la versión real de la app (antes fija en v3.0)',
    ],
  },
  {
    version: '3.6.0',
    date: '2026-08-31',
    title: 'Auto-Actualización de la APK desde GitHub Releases',
    changes: [
      '🔄 La app Android comprueba GitHub Releases al iniciarse y detecta versiones nuevas',
      '⬇️ Dialog de actualización: "Actualizar ahora" o "Después" (se ofrece de nuevo al reiniciar)',
      '📦 Descarga del APK con barra de progreso integrada en la app',
      '🤖 Instalación nativa: Android abre el instalador del sistema al terminar la descarga',
      '🔐 Gestión automática del permiso "Instalar apps desconocidas" (Android 8+)',
      '🔎 Botón "Comprobar actualizaciones" en Configuración → Sistema',
      '☁️ Nuevo endpoint /api/release: proxy cacheado de GitHub Releases (sin rate-limits)',
    ],
  },
  {
    version: '3.5.3',
    date: '2026-08-30',
    title: 'App Android Premium + Landing con Descarga APK',
    changes: [
      '🎨 Nuevo icono de la app con diseño profesional paloma neón',
      '📱 FIX Android: header y barra inferior ya no invaden las barras del sistema (safe-area edge-to-edge)',
      '⬇️ Landing: botón de descarga directa del APK desde GitHub Releases',
      '🗂️ Migraciones Prisma formales (adiós al db push destructivo en cada deploy)',
      '✉️ Cuentas de email marcadas como verificadas en el primer login exitoso',
      '🌙 Iconos claros en barra de estado Android (coherentes con el tema oscuro)',
    ],
  },
  {
    version: '3.5.2',
    date: '2026-08-30',
    title: 'Endurecimiento de Seguridad + Fixes Críticos',
    changes: [
      '🔒 /api/auth/user ahora exige autenticación (antes exponía datos del primer usuario)',
      '🔒 Rate limiting anti fuerza bruta en código de acceso y activación de licencias',
      '🔒 Webhook de Telegram fail-closed + validación del importe de pagos Stars',
      '🔒 Cron jobs protegidos con CRON_SECRET obligatoria (fail-closed)',
      '🔧 FIX: subida de fotos reparada (nueva ruta /api/upload con Cloudinary)',
      '🔧 FIX: activación de licencias por Telegram Stars (payload JSON mal parseado)',
      '📊 Gráfico de Evolución Económica con datos reales (antes mock)',
      '🧹 Botones de administrador y "Limpiar Feed" de notificaciones ahora funcionales',
      '🧹 Código muerto eliminado (blob.ts, TelegramScript.tsx)',
      '📚 Documentación de rutas API actualizada a la realidad del código',
    ],
  },
  {
    version: '3.5.1',
    date: '2026-08-17',
    title: 'Mercado con vinculación de palomas + Dialog de actualización fix',
    changes: [
      '🏪 Mercado: vincula palomas del palomar al publicar venta',
      '✅ Al vender: la paloma se da de baja automáticamente del palomar',
      '🔄 Auto-completar título y foto al seleccionar paloma',
      '⚠️ Aviso visible: "Al venderse se dará de baja del palomar"',
      '🔔 Dialog de actualización: ahora muestra novedades en cada release',
      '📊 Progreso mensual de capturas rediseñado (barras más grandes)',
      '🏆 Podio adaptativo: se muestra con 1, 2 o 3 participantes',
    ],
  },
  {
    version: '3.5.0',
    date: '2026-08-16',
    title: 'Plataforma Social: Competiciones Globales + Mercado + Puntos',
    changes: [
      '🏆 Competiciones globales compartidas entre todos los criadores',
      '📊 Rankings automáticos de capturas (semana/mes/año/histórico)',
      '💎 Sistema de puntos acumulables canjeables por licencia (500pts = 1 año)',
      '🥇 Premiación automática: 1º=200pts, 2º=120pts, 3º=80pts',
      '🏪 Mercado común: publica y compra palomas/artículos de todos los usuarios',
      '🔔 Dialog de actualización automática al detectar nueva versión',
    ],
  },
  {
    version: '3.4.0',
    date: '2026-08-15',
    title: 'UX Móvil + Búsqueda Global + Offline',
    changes: [
      '📱 Bottom Navigation Bar con 5 items aurora',
      '🔄 Pull-to-refresh en listados con indicador neón',
      '📳 Haptic feedback nativo para APK (Capacitor)',
      '💎 Skeleton loaders premium con shimmer aurora',
      '🔍 Búsqueda global de palomas en Command Palette (Ctrl+K)',
      '📦 Cola de sincronización offline con localStorage',
      '📶 Indicadores de offline/sincronizando en header',
    ],
  },
  {
    version: '3.3.0',
    date: '2026-08-15',
    title: 'Aurora Synthwave Completo + Toasts Premium',
    changes: [
      '🌌 Aurora Synthwave extendido a TODAS las pantallas',
      '✨ Cards holográficas con glow por color de rol',
      '🎨 Drawer lateral con tinte de color por módulo',
      '📊 Charts neón en estadísticas',
      '🔔 Command Palette holográfico',
      '🍞 Toasts premium con barra neón superior',
      '👤 PigeonProfileScreen con glow del color del rol',
      '💑 BreedingDetailScreen con macho cian + hembra magenta',
    ],
  },
  {
    version: '3.2.0',
    date: '2026-08-14',
    title: 'Aurora Synthwave — Rediseño Completo',
    changes: [
      '🎨 Nuevo sistema de paleta: magenta + cian + violeta + amarillo neón',
      '🌌 Fondos aurora boreal animados en todas las pantallas',
      '✨ Efectos neón reales: glow-border, holo-border, text-neon',
      '🎆 SplashScreen con partículas neón + logo holográfico',
      '🌅 Landing hero con aurora completa + partículas',
      '📊 Dashboard con contadores animados + insight holográfico',
      '🌙 Modo oscuro forzado por defecto (synthwave)',
    ],
  },
  {
    version: '3.1.0',
    date: '2026-08-14',
    title: 'Efectos Premium + Command Palette + Responsive',
    changes: [
      '⌨️ Command Palette con Ctrl+K (búsqueda global de pantallas)',
      '📱 Responsive: app se adapta a escritorio/tablet sin romper móvil',
      '✨ 18 efectos CSS premium (glow-pulse, shimmer, breathe, mesh-gradient)',
      '🔢 Contadores animados en dashboard (Framer Motion useInView)',
      '💎 Skeleton loaders premium con shimmer aurora',
      '🎯 Botones con efecto magnético + glow neón',
    ],
  },
  {
    version: '3.0.0',
    date: '2026-08-13',
    title: 'Migración PWA + Landing + Seguridad',
    changes: [
      '🚀 Migración de Tauri a PWA (Service Worker + manifest + icons)',
      '🌅 Landing page ultramoderna con 7 secciones',
      '🔒 Cerrado agujero de seguridad en /api/license/status',
      '📡 Notificaciones automáticas (TreatmentPlan + Notification)',
      '💳 Pago con Telegram Stars (createInvoiceLink)',
      '⚡ Cache de extractUserId + rate limiting',
      '🤖 Cron job GitHub Actions cada 15 minutos',
      '✅ Testing con Vitest (54 tests)',
      '📱 Configuración Capacitor APK (Opción B)',
    ],
  },
  {
    version: '2.1.0',
    date: '2026-04-12',
    title: 'App Original con Tauri',
    changes: [
      '🕊️ Gestión integral de palomares (9 módulos)',
      '🐦 CRUD de palomas con genealogía',
      '❤️ Reproducción con corredores + cálculo de eclosión',
      '💊 Tratamientos médicos con calendario',
      '🎯 Registro de capturas',
      '💰 Compra y venta con balance financiero',
      '📊 Estadísticas con gráficos interactivos',
      '🔐 Sistema de licencias con trial de 30 días',
    ],
  },
];

// Versión anterior (para comparar en el dialog)
export const PREVIOUS_VERSION = '4.0.0';
