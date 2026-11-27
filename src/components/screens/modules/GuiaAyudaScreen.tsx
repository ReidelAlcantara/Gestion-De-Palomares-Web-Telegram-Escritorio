'use client';

// ============================================
// GUÍA DE LA APLICACIÓN — pestaña de Configuración
// ============================================
// Manual completo de PalomaGest embebido en la app (petición
// 2026-11-22): toda la información explicativa desde el inicio
// (registro, palomar, licencia) hasta cada módulo, con capturas
// de pantalla reales tomadas del dev server (public/guide/*.png).
//
// Estructura: acordeón por capítulos. Cada capítulo lleva
// explicación + captura + consejos. Sin dependencias externas:
// las imágenes se sirven desde /public y el texto vive aquí.
// ============================================

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  BookOpen,
  ChevronDown,
  Rocket,
  Bird,
  Heart,
  Pill,
  Target,
  Trophy,
  BarChart3,
  Settings,
  Key,
  Wifi,
  Download,
  Lightbulb,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';

// ---------- Tipos ----------
interface Capitulo {
  id: string;
  titulo: string;
  icono: React.ElementType;
  color: string;
  bg: string;
  secciones: Array<{
    subtitulo?: string;
    parrafos: string[];
    captura?: string; // ruta en /public/guide/
    capturaAlt?: string;
    lista?: string[];
    consejo?: string;
  }>;
}

// ---------- Contenido de la guía ----------
const CAPITULOS: Capitulo[] = [
  {
    id: 'inicio',
    titulo: 'Inicio y Registro',
    icono: Rocket,
    color: 'text-violet-500',
    bg: 'bg-violet-500/10',
    secciones: [
      {
        parrafos: [
          'Al abrir PalomaGest por primera vez verás la pantalla de bienvenida con las novedades de la versión. La app funciona en tres entornos: como mini-app dentro de Telegram, como página web/PWA instalable en el navegador, y como APK para Android. Tu cuenta y tus datos son los mismos en los tres.',
          'El registro pide dos cosas: un nombre de usuario y el nombre de tu palomar. Si te registras desde Telegram, la app usa tu cuenta de Telegram directamente; en la web y en la APK entras con tu cuenta de Telegram o de Google; y en la mini app de QvaPay, con tu cuenta QvaPay.',
          'Después del registro configuras tu palomar: nombre, ubicación y una foto opcional. Esta información aparece en los rankings globales de capturas y en tu perfil público de criador.',
        ],
        captura: 'landing.png',
        capturaAlt: 'Pantalla de bienvenida de PalomaGest',
        consejo: 'Instala la app como PWA desde el menú del navegador («Añadir a pantalla de inicio») para abrirla como si fuera una app nativa, con su icono y sin barra de direcciones.',
      },
      {
        subtitulo: 'El Dashboard (Inicio)',
        parrafos: [
          'El dashboard es tu centro de mando. Arriba están los indicadores globales: total de palomas, camadas en curso, tratamientos activos y capturas del mes. Toca cualquier tarjeta para saltar directo a ese módulo.',
          'Debajo, las «Acciones Inteligentes» te llevan con un toque a las tareas más comunes: registrar una paloma nueva, iniciar una camada, añadir un tratamiento o registrar una captura.',
          'La sección de actividad reciente resume lo último que pasó: eclosiones próximas, tratamientos en curso y capturas recientes.',
        ],
        captura: 'dashboard.png',
        capturaAlt: 'Dashboard con KPIs y accesos rápidos',
      },
    ],
  },
  {
    id: 'palomar',
    titulo: 'Mi Palomar',
    icono: Bird,
    color: 'text-blue-500',
    bg: 'bg-blue-500/10',
    secciones: [
      {
        parrafos: [
          'Mi Palomar es el inventario de todas tus palomas. Cada ficha guarda: nombre, anilla (band), color, raza, sexo, rol (reproductor, vuelo, etc.), foto y estado activo/inactivo.',
          'Toca una paloma para abrir su perfil completo: ahí ves su linaje (padre y madre), su historial de camadas como padre o madre, sus capturas logradas y su historial médico.',
          'Los colores, razas y roles salen de listas configurables — puedes editarlas en Configuración → Listas para adaptarlas a tu forma de trabajar.',
        ],
        captura: 'mi-palomar.png',
        capturaAlt: 'Listado de palomas del palomar',
        consejo: 'Al dar de alta una paloma, asigna padre y madre si ya existen en el inventario: la app construye el árbol genealógico automáticamente y lo usa para evitar cruces entre parientes cercanos.',
      },
      {
        subtitulo: 'Registrar una paloma nueva',
        parrafos: [
          'El formulario de alta pide solo lo esencial: nombre y color. Todo lo demás (anilla, raza, sexo, rol, foto, padres) es opcional y puedes completarlo después editando la ficha.',
          'La foto se puede tomar con la cámara del teléfono en el momento o elegir de la galería. Se optimiza automáticamente antes de subir.',
        ],
        captura: 'mi-palomar-add.png',
        capturaAlt: 'Formulario de nueva paloma',
      },
    ],
  },
  {
    id: 'reproduccion',
    titulo: 'Reproducción',
    icono: Heart,
    color: 'text-pink-500',
    bg: 'bg-pink-500/10',
    secciones: [
      {
        parrafos: [
          'El módulo de cría gestiona camadas: eliges un padre y una madre, y la app calcula y notifica cada hito del ciclo — puesta de huevos (unos 10 días después), eclosión (17-19 días de incubación), anillado de los pichones (a los 7 días), cambio de plumaje, determinación del sexo y destete.',
          'Cada camada tiene su pantalla de detalle con la línea de tiempo del ciclo y los pichones resultantes. Los pichones anillados se añaden automáticamente a Mi Palomar con su linaje completo.',
          'Las notificaciones de reproducción llegan al feed de la campana y (si tienes cuenta Telegram) como mensaje del bot.',
        ],
        captura: 'reproduccion.png',
        capturaAlt: 'Listado de camadas activas',
        consejo: 'Cuando una camada se completa, marca los pichones supervivientes: la app calcula estadísticas de productividad por pareja para que descubras tus mejores reproductores.',
      },
    ],
  },
  {
    id: 'tratamientos',
    titulo: 'Salud y Tratamientos',
    icono: Pill,
    color: 'text-orange-500',
    bg: 'bg-orange-500/10',
    secciones: [
      {
        parrafos: [
          'Aquí registras tratamientos médicos: desparasitaciones, vacunas, antibióticos o cualquier medicación. Cada tratamiento define medicamento, dosis, fecha de inicio y fin, y las palomas afectadas (puedes seleccionar todo el palomar de golpe).',
          'La app genera un plan de recordatorios diarios durante el tratamiento y avisa del inicio y del fin. Si un día no marcas la dosis, la notificación lo recuerda.',
          'El historial médico de cada paloma se acumula en su perfil: ahí ves todos los tratamientos que ha recibido con fechas y medicamentos.',
        ],
        captura: 'tratamientos.png',
        capturaAlt: 'Tratamientos activos del palomar',
      },
    ],
  },
  {
    id: 'capturas',
    titulo: 'Capturas',
    icono: Target,
    color: 'text-cyan-500',
    bg: 'bg-cyan-500/10',
    secciones: [
      {
        parrafos: [
          'Una «captura» es cuando una de tus palomas seduce y trae a una paloma ajena al palomar (o viceversa). Este módulo las registra: quién capturó, quién fue capturado, fecha y lugar.',
          'Cada captura vale 50 puntos para el ranking global de criadores, y el «palomo seductor» (el ave con más capturas del período) también puntúa en su propio ranking.',
          'El detalle de cada captura incluye el progreso mensual con el total de puntos acumulados.',
        ],
        captura: 'capturas.png',
        capturaAlt: 'Registro de capturas',
        consejo: 'Las capturas borradas no cuentan para los rankings — si registraste una por error, elimínala y el ranking se recalcula al momento.',
      },
      {
        subtitulo: 'Registrar una captura',
        parrafos: [
          'Selecciona tu paloma capturadora de la lista, describe la capturada (o selecciónala si ya es conocida), e indica fecha y lugar. El punto se acredita automáticamente.',
        ],
        captura: 'capturas-add.png',
        capturaAlt: 'Formulario de nueva captura',
      },
    ],
  },
  {
    id: 'competiciones',
    titulo: 'Competiciones y Puntos',
    icono: Trophy,
    color: 'text-amber-500',
    bg: 'bg-amber-500/10',
    secciones: [
      {
        parrafos: [
          'El módulo de Competiciones tiene dos partes: las competiciones organizadas (con resultados en vivo y premios) y los rankings globales por capturas — semanal, mensual, anual o histórico.',
          'Los puntos se ganan así: 50 puntos por cada captura registrada, y premios de ranking al cierre de cada período (1º = 200, 2º = 120, 3º = 80).',
          'Los puntos acumulados se canjean por licencia: con 500 puntos obtienes un año de licencia gratis desde la pantalla Licencia.',
          'La pestaña de rankings también destaca al «palomo seductor» líder del período — la ave con más capturas de toda la comunidad.',
        ],
        captura: 'competiciones.png',
        capturaAlt: 'Rankings de capturas y palomos seductores',
      },
    ],
  },
  {
    id: 'compra-venta',
    titulo: 'Compra-Venta y Mercado',
    icono: BarChart3,
    color: 'text-emerald-500',
    bg: 'bg-emerald-500/10',
    secciones: [
      {
        parrafos: [
          'Lleva las cuentas del palomar: gastos (comida, medicamentos, material) e ingresos (venta de pichones, premios). Cada transacción lleva concepto, monto, fecha y categoría.',
          'El Mercado Común es un tablero global donde cualquier usuario puede publicar palomas o artículos en venta, con precio y fotos. Los demás pueden verlos y contactarte.',
          'Los pagos se gestionan a través de QvaPay cuando corresponde; la app registra el enlace entre la venta y el cobro.',
        ],
      },
    ],
  },
  {
    id: 'estadisticas',
    titulo: 'Estadísticas',
    icono: BarChart3,
    color: 'text-teal-500',
    bg: 'bg-teal-500/10',
    secciones: [
      {
        parrafos: [
          'El módulo de Estadísticas resume la salud de tu palomar: evolución mensual del censo, capturas por mes, productividad de parejas, balance económico y gráficos comparativos por año.',
          'Las estadísticas se recalculan con cada dato que registras — no hay que «cerrar» ningún período a mano.',
        ],
        captura: 'estadisticas.png',
        capturaAlt: 'Gráficos y estadísticas del palomar',
      },
    ],
  },
  {
    id: 'configuracion',
    titulo: 'Configuración y Licencia',
    icono: Settings,
    color: 'text-amber-500',
    bg: 'bg-amber-500/10',
    secciones: [
      {
        parrafos: [
          'La Configuración tiene cinco pestañas: Mi Perfil (datos del palomar y foto), Listas (colores, razas, roles y categorías personalizables), Diseño (modo oscuro y manual de la app), Sistema (respaldos, sincronización, soporte) y esta Guía.',
          'El respaldo exporta TODOS tus datos a un archivo JSON que puedes restaurar en cualquier momento. En Telegram el archivo se comparte a un chat (guárdalo en «Mensajes guardados»); en la web se descarga directo.',
          'La Licencia activa la app. Empiezas con una prueba; después puedes canjear puntos (500 = 1 año) o comprar la licencia. Cada licencia vale para 2 dispositivos.',
        ],
        captura: 'configuracion.png',
        capturaAlt: 'Pantalla de configuración',
      },
    ],
  },
  {
    id: 'offline',
    titulo: 'Modo Offline y Sync',
    icono: Wifi,
    color: 'text-sky-500',
    bg: 'bg-sky-500/10',
    secciones: [
      {
        parrafos: [
          'PalomaGest funciona SIN conexión: los cambios que hagas sin red se guardan en tu dispositivo y se sincronizan automáticamente cuando vuelve la conexión.',
          'En Configuración → Sistema → Sincronización ves el estado en vivo: pendientes por subir, última sincronización y un botón para forzar la subida.',
          'Los datos de solo lectura (rankings, mercado, competiciones) se cachean 24 h con aviso de antigüedad, así la app sigue siendo útil sin red.',
        ],
        consejo: 'Si cambias de teléfono o reinstalas, entra con la misma cuenta: la sincronización baja todo tu palomar de nuevo al dispositivo.',
      },
    ],
  },
  {
    id: 'seguridad',
    titulo: 'Seguridad y Sesiones',
    icono: ShieldCheck,
    color: 'text-red-500',
    bg: 'bg-red-500/10',
    secciones: [
      {
        parrafos: [
          'Tu sesión se guarda con un token seguro que se puede revocar desde Configuración → Sistema → Sesiones: «Cerrar todas las sesiones» invalida los accesos de otros dispositivos en menos de un minuto.',
          'Cada usuario solo ve sus propios datos: palomas, camadas, tratamientos y transacciones se filtran por cuenta en el servidor, siempre.',
          'Puedes exportar y borrar todos tus datos cuando quieras (Zona Peligrosa → Reiniciar datos) — el borrado es real e irreversible.',
        ],
      },
    ],
  },
];

// ---------- Componente ----------
export function GuiaAyudaScreen() {
  const [abierto, setAbierto] = useState<string | null>('inicio');

  return (
    <div className="space-y-4">
      {/* Portada de la guía */}
      <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-3">
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <BookOpen className="size-5" />
          </div>
          <div>
            <h3 className="text-xs font-black uppercase tracking-widest">Manual de la Aplicación</h3>
            <p className="text-[10px] font-bold text-muted-foreground opacity-70">
              Todo lo que PalomaGest puede hacer por tu palomar
            </p>
          </div>
        </div>
        <p className="text-[11px] font-medium text-muted-foreground leading-relaxed">
          Esta guía explica la app desde cero: el registro, cada módulo con sus pantallas
          reales, el sistema de puntos, el modo offline y la seguridad de tus datos.
          Despliega cualquier capítulo para leerlo completo.
        </p>
      </div>

      {/* Acordeón de capítulos */}
      {CAPITULOS.map((cap) => {
        const isAbierto = abierto === cap.id;
        return (
          <div key={cap.id} className="glass-card rounded-3xl overflow-hidden">
            <button
              onClick={() => setAbierto(isAbierto ? null : cap.id)}
              className="w-full flex items-center gap-3 p-4 sm:p-5 text-left hover:bg-muted/20 transition-colors"
            >
              <div className={`size-10 rounded-xl ${cap.bg} ${cap.color} flex items-center justify-center flex-shrink-0`}>
                <cap.icono className="size-5" />
              </div>
              <span className="flex-1 text-xs font-black uppercase tracking-widest">
                {cap.titulo}
              </span>
              <ChevronDown
                className={`size-4 text-muted-foreground transition-transform duration-300 ${isAbierto ? 'rotate-180' : ''}`}
              />
            </button>

            <AnimatePresence initial={false}>
              {isAbierto && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.3, ease: 'easeInOut' }}
                  className="overflow-hidden"
                >
                  <div className="px-4 sm:px-5 pb-5 space-y-5">
                    {cap.secciones.map((sec, i) => (
                      <div key={i} className="space-y-3">
                        {sec.subtitulo && (
                          <h4 className="text-[11px] font-black uppercase tracking-widest text-primary">
                            {sec.subtitulo}
                          </h4>
                        )}
                        {sec.parrafos.map((p, j) => (
                          <p key={j} className="text-[11px] font-medium text-foreground/80 leading-relaxed">
                            {p}
                          </p>
                        ))}

                        {sec.lista && (
                          <ul className="space-y-1.5 pl-1">
                            {sec.lista.map((item, k) => (
                              <li key={k} className="text-[11px] font-medium text-foreground/80 flex gap-2">
                                <span className="text-primary mt-0.5">•</span> {item}
                              </li>
                            ))}
                          </ul>
                        )}

                        {sec.captura && (
                          <figure className="space-y-1.5">
                            <div className="rounded-2xl overflow-hidden border border-white/10 bg-black/20">
                              { }
                              <img
                                src={`/guide/${sec.captura}`}
                                alt={sec.capturaAlt || cap.titulo}
                                className="w-full h-auto object-contain"
                                loading="lazy"
                              />
                            </div>
                            {sec.capturaAlt && (
                              <figcaption className="text-[9px] font-bold text-muted-foreground/60 uppercase tracking-widest text-center">
                                {sec.capturaAlt}
                              </figcaption>
                            )}
                          </figure>
                        )}

                        {sec.consejo && (
                          <div className="flex gap-2.5 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20">
                            <Lightbulb className="size-4 text-amber-500 flex-shrink-0 mt-0.5" />
                            <p className="text-[10px] font-bold text-amber-600 dark:text-amber-400 leading-relaxed">
                              {sec.consejo}
                            </p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}

      {/* Pie: soporte */}
      <div className="glass-card p-5 rounded-3xl flex items-start gap-3">
        <Smartphone className="size-5 text-primary flex-shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="text-xs font-black uppercase tracking-widest">¿Necesitas ayuda?</p>
          <p className="text-[10px] font-bold text-muted-foreground/70 leading-relaxed">
            En Configuración → Sistema → Soporte y Sugerencias puedes enviar cualquier
            duda o idea directamente al equipo — llega con los datos de tu dispositivo
            para responderte mejor.
          </p>
        </div>
      </div>
    </div>
  );
}
