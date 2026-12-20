// ============================================
// CONTENIDO DEL TOUR DE BIENVENIDA - PalomaGest (v4.26.0)
// ============================================
// Fuente única de las láminas explicativas de los módulos que recorre
// el wizard de bienvenida (OnboardingWizard). Encargo del dueño:
// «luego de la pantalla de presentación, un tutorial con la
// explicación que ya tiene MÁS cómo se registra una paloma,
// funcionamiento de reproducción, tratamientos médicos, capturas y
// competiciones — en fin, breve descripción de todos los módulos».
//
// CONTRATO (lo ataba el test tour-content.test.ts): cada módulo al
// que el usuario puede navegar (BottomNav: barra flotante + hoja
// «Más», excluyendo pantallas de flujo y formularios) DEBE tener
// aquí su lámina. Si mañana se añade un módulo a la navegación sin
// lámina de tour, el CI rompe — el tour no puede volver a quedarse
// desactualizado en silencio (misma clase de contrato que
// CLIENT_SENT_HEADERS ↔ CORS).
// ============================================
import {
  Bird, Heart, Pill, Target, Trophy, DollarSign,
  BarChart3, Settings, Key, Bot,
  type LucideIcon,
} from 'lucide-react';
import type { Screen } from '@/store/app-store';

export interface TourSlide {
  /** Pantalla/módulo que explica (para el contrato con la navegación). */
  moduleId: Screen;
  /** Icono de la lámina (lucide). */
  icon: LucideIcon;
  title: string;
  description: string;
  /** Clases Tailwind de color del icono (look TipsScreen). */
  color: string;
  /** Clases Tailwind del fondo del icono. */
  bg: string;
}

export const TOUR_SLIDES: TourSlide[] = [
  {
    moduleId: 'mi-palomar',
    icon: Bird,
    title: 'Mi Palomar — registra tus palomas',
    description:
      'Pulsa «+» y crea la ficha de cada paloma: nombre, anillo, chip/RFID, color, rol y foto. En la ficha ves su historial y su genética: pedigrí de 5 generaciones y el COI de consanguinidad.',
    color: 'text-cyan-500',
    bg: 'bg-cyan-500/10',
  },
  {
    moduleId: 'reproduccion',
    icon: Heart,
    title: 'Reproducción — cruces, camadas y ADN',
    description:
      'Empareja palomas y sigue cada nidada. El planificador ADN (botón «ADN») evalúa todas las parejas posibles con su COI y recomienda la menos consanguínea — la decisión sigue siendo tuya.',
    color: 'text-pink-500',
    bg: 'bg-pink-500/10',
  },
  {
    moduleId: 'tratamientos',
    icon: Pill,
    title: 'Salud 2.0 — tratamientos y prevención',
    description:
      'Registra tratamientos con su período de RETIRADA (quién no puede competir y hasta cuándo), planes preventivos del calendario sanitario con aviso por bot, y el botiquín con vencimientos.',
    color: 'text-orange-500',
    bg: 'bg-orange-500/10',
  },
  {
    moduleId: 'capturas',
    icon: Target,
    title: 'Capturas pro — temporadas y velocidad',
    description:
      'Temporadas y jornadas con ranking de VELOCIDAD en m/min, correlación con el clima y rivalidades. Importa además el GPX/KML de tu reloj en la pestaña Telemetría.',
    color: 'text-amber-500',
    bg: 'bg-amber-500/10',
  },
  {
    moduleId: 'competiciones',
    icon: Trophy,
    title: 'Liga digital — clubes y torneos',
    description:
      'Competiciones globales de siempre MÁS tu club con torneos de puntuación configurable y la tabla de posiciones en vivo — con inscripción bloqueada si tu paloma está en retirada.',
    color: 'text-yellow-500',
    bg: 'bg-yellow-500/10',
  },
  {
    moduleId: 'compra-venta',
    icon: DollarSign,
    title: 'Comunidad — mercado, subastas y perfil',
    description:
      'El balance de tus finanzas MÁS la plaza: subastas temporales con anti-sniping, reputación entre criadores, «se busca» comunitario y el perfil público de tu palomar para presumir.',
    color: 'text-emerald-500',
    bg: 'bg-emerald-500/10',
  },
  {
    moduleId: 'copiloto',
    icon: Bot,
    title: 'Copiloto IA — pregunta a tu palomar',
    description:
      'El asistente responde en español sobre TUS datos reales («¿cómo va mi palomar?») y te manda un informe semanal con tres señales accionables. Tu pregunta nunca se guarda.',
    color: 'text-sky-500',
    bg: 'bg-sky-500/10',
  },
  {
    moduleId: 'estadisticas',
    icon: BarChart3,
    title: 'Estadísticas del palomar',
    description:
      'Gráficos de todo tu ecosistema: población, nacimientos, capturas por paloma, actividad mensual y resumen económico.',
    color: 'text-violet-500',
    bg: 'bg-violet-500/10',
  },
  {
    moduleId: 'configuracion',
    icon: Settings,
    title: 'Configuración y Licencia',
    description:
      'Personaliza listas (colores, razas, enfermedades), notificaciones, respaldo de datos y tu plan: Free completo en límites o Pro sin límites. Aquí puedes repetir este tutorial cuando quieras.',
    color: 'text-slate-500',
    bg: 'bg-slate-500/10',
  },
];

/**
 * Ids de módulo explicados por el tour (para el test de contrato).
 * 'licencia' se explica dentro de la lámina de Configuración (no
 * merece lámina propia en el tour de bienvenida), y 'dashboard' es
 * el destino FINAL del tour («Ir al Dashboard») — tampoco lámina.
 * V5 Fase H: la lámina del copiloto hace explícita la novedad V5
 * (accesible desde Dashboard/paleta; el contrato del tour permite
 * láminas de módulos no raíz de la barra — es un superconjunto).
 */
export const TOUR_MODULE_IDS: readonly Screen[] = [
  ...TOUR_SLIDES.map((s) => s.moduleId),
  'licencia',
  'dashboard',
];
