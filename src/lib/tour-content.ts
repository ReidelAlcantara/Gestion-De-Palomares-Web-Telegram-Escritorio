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
  BarChart3, Settings, Key,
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
      'Pulsa «+» y crea la ficha de cada paloma: nombre, anillo, color, raza, rol (padre, madre, vuelo…) y foto. Desde la ficha ves todo su historial: crías, tratamientos y capturas.',
    color: 'text-cyan-500',
    bg: 'bg-cyan-500/10',
  },
  {
    moduleId: 'reproduccion',
    icon: Heart,
    title: 'Reproducción — cruces y nidadas',
    description:
      'Empareja dos palomas y sigue cada nidada: puesta de huevos, fecha de eclosión y pichones nacidos. Los pichones pasan a tu palomar con su linaje completo.',
    color: 'text-pink-500',
    bg: 'bg-pink-500/10',
  },
  {
    moduleId: 'tratamientos',
    icon: Pill,
    title: 'Tratamientos médicos',
    description:
      'Registra cada tratamiento: enfermedad, medicamento, dosis y duración. El calendario te muestra qué palomas están en cura y cuándo terminan.',
    color: 'text-orange-500',
    bg: 'bg-orange-500/10',
  },
  {
    moduleId: 'capturas',
    icon: Target,
    title: 'Registro de Capturas',
    description:
      'Anota cada captura: tu paloma, la paloma capturada (anillo, color, sexo), fecha, hora y clima. Las estadísticas de capturas alimentan los rankings.',
    color: 'text-amber-500',
    bg: 'bg-amber-500/10',
  },
  {
    moduleId: 'competiciones',
    icon: Trophy,
    title: 'Competiciones y rankings',
    description:
      'Crea competiciones, registra participaciones y resultados. El ranking se calcula solo y los mejores puestos se premian desde la app.',
    color: 'text-yellow-500',
    bg: 'bg-yellow-500/10',
  },
  {
    moduleId: 'compra-venta',
    icon: DollarSign,
    title: 'Compra-Venta — finanzas del palomar',
    description:
      'Controla el dinero: compras de artículos, ventas de palomas y el balance de tu actividad palomera, con el precio de cada operación.',
    color: 'text-emerald-500',
    bg: 'bg-emerald-500/10',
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
 */
export const TOUR_MODULE_IDS: readonly Screen[] = [
  ...TOUR_SLIDES.map((s) => s.moduleId),
  'licencia',
  'dashboard',
];
