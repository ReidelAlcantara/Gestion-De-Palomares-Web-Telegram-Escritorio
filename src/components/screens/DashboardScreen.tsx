// ============================================
// DASHBOARD SCREEN - "Statify Prime" Dashboard - PalomaGest
// Centro de control principal con estética premium.
// Muestra KPIs globales, acciones inteligentes y actividad reciente.
//
// Diseño: Glassmorphism, Gradientes vivos, Animaciones Spring & Stagger.
//
// v4.3.0 (sprint dashboard):
//  - Actividad Reciente REAL: feed de /api/dashboard/activity con
//    timestamps relativos (timeAgo) — antes era un mock con textos
//    falsos ("Hace poco"/"Hoy") fabricados con 2 requests extra.
//  - KPI "Salud" honesto: trata de activeTreatments (vigentes HOY),
//    no "creados en los últimos 30 días".
//  - KPIs clicables (cada carta lleva a su módulo) y "En Cría" con
//    chip de eclosiones próximas/atrasadas (expectedHatchDate).
//  - Insight re-priorizado: eclosión atrasada > eclosiones próximas >
//    cruces en curso > tratamientos activos > capturas.
//  - Errata "reproducciónes" → "reproducciones".
//  - Campana→licencia con punto falso de "sin leer" reemplazada por
//    un acceso honesto a la suscripción (Crown, sin punto).
//  - Si la API falla (offline), tarjeta de error con reintento —
//    antes el fallback mentía ("registra tu primera paloma").
// ============================================
'use client';

import { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { motion, useInView, useMotionValue, useTransform, animate } from 'framer-motion';
import {
  Bird,
  Heart,
  Pill,
  Target,
  Plus,
  TrendingUp,
  Clock,
  Activity,
  Zap,
  ChevronRight,
  Crown,
  User,
  Users,
  LayoutGrid,
  Egg,
  AlertTriangle,
  Coins,
  RefreshCw,
  Bot,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppStore, type Screen } from '@/store/app-store';
import { apiFetch } from '@/lib/api';
import { timeAgo } from '@/lib/time-ago';
import { Badge } from '@/components/ui/badge';
// V5 Fase A (P8-2, i18n ES/EN): saludo y rótulos del dashboard bilingües
import { useI18n } from '@/lib/i18n-store';
// V5 Fase A (P8-1): banner cuando el usuario opera como cuidador sobre
// el palomar de un dueño (modo online declarado — plan V5 §7.5)
import { useLoftContextStore } from '@/lib/loft-context-store';

// ============================================
// Variantes de Animación
// ============================================
const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.08, delayChildren: 0.1 },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 20, scale: 0.95 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: 'spring' as const, stiffness: 100, damping: 15 }
  },
};

// ============================================
// Tipos — contrato v4.3.0 de /api/dashboard/stats
// ============================================
interface DashboardStats {
  totalPigeons: number;
  activePigeons: number;
  activeBreedings: number;
  activeTreatments: number;
  capturesThisMonth: number;
  upcomingHatches: number;
  overdueHatches: number;
}

type ActivityKind = 'pigeon' | 'breeding' | 'treatment' | 'capture' | 'transaction';

interface RecentActivityItem {
  id: string;
  kind: ActivityKind;
  text: string;
  at: string;
  itemId: string;
}

/** Visual + navegación por tipo de evento (el cliente decide, no el JSON). */
const ACTIVITY_META: Record<ActivityKind, {
  icon: React.ElementType;
  color: string;
  gradient: string;
  open: (itemId: string) => void;
}> = {
  pigeon: {
    icon: Bird,
    color: 'text-blue-500',
    gradient: 'from-blue-500/20 to-indigo-500/20',
    open: (id) => {
      useAppStore.getState().setSelectedPigeonId(id);
      useAppStore.getState().navigate('mi-palomar-profile');
    },
  },
  breeding: {
    icon: Heart,
    color: 'text-pink-500',
    gradient: 'from-pink-500/20 to-rose-500/20',
    open: (id) => {
      useAppStore.getState().setSelectedBreedingId(id);
      useAppStore.getState().navigate('reproduccion-detail');
    },
  },
  treatment: {
    icon: Pill,
    color: 'text-orange-500',
    gradient: 'from-orange-500/20 to-amber-500/20',
    open: (id) => {
      useAppStore.getState().setSelectedTreatmentId(id);
      useAppStore.getState().navigate('tratamientos-detail');
    },
  },
  capture: {
    icon: Target,
    color: 'text-cyan-500',
    gradient: 'from-cyan-500/20 to-teal-500/20',
    open: (id) => {
      useAppStore.getState().setSelectedCaptureId(id);
      useAppStore.getState().navigate('capturas-detail');
    },
  },
  transaction: {
    icon: Coins,
    color: 'text-emerald-500',
    gradient: 'from-emerald-500/20 to-green-500/20',
    open: () => {
      useAppStore.getState().navigate('compra-venta');
    },
  },
};

// ============================================
// Componentes Auxiliares
// ============================================

/**
 * Contador animado: anima un número de 0 a value cuando entra en viewport
 */
function AnimatedCounter({ value, loading }: { value: number; loading: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '-50px' });
  const count = useMotionValue(0);
  const rounded = useTransform(count, (latest) => Math.round(latest));

  useEffect(() => {
    if (inView && !loading) {
      const controls = animate(count, value, {
        duration: 1.2,
        ease: 'easeOut' as const,
      });
      return controls.stop;
    }
  }, [inView, value, loading, count]);

  useEffect(() => {
    return rounded.on('change', (v) => {
      if (ref.current) ref.current.textContent = String(v);
    });
  }, [rounded]);

  return (
    <span ref={ref} className={loading ? 'animate-pulse' : ''}>
      {loading ? '---' : '0'}
    </span>
  );
}

/** Chip de estado para los KPI (eclosiones próximas / atrasadas).
    FIX (sesión 23): max-width + truncate — "12 eclosiones" ya no
    ensancha la tarjeta más allá de su ancho disponible. */
function StatBadge({ tone, children, title }: {
  tone: 'info' | 'warning';
  children: React.ReactNode;
  title?: string;
}) {
  const toneClass = tone === 'warning'
    ? 'bg-amber-500/15 text-amber-500 border-amber-500/30'
    : 'bg-primary/15 text-primary border-primary/30';
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 mt-2 px-2 py-0.5 rounded-full border text-[9px] font-black uppercase tracking-wider max-w-full ${toneClass}`}
    >
      {children}
    </span>
  );
}

/**
 * Tarjeta de KPI Global Premium — v4.3.0: clicable (lleva a su módulo)
 * y con chip opcional de estado (eclosiones del KPI "En Cría").
 */
function StatCard({ label, value, icon: Icon, colorClass, onClick, badge, badgeTone = 'info', badgeTitle, loading }: {
  label: string;
  value: number;
  icon: React.ElementType;
  colorClass: string;
  onClick?: () => void;
  badge?: string | null;
  badgeTone?: 'info' | 'warning';
  badgeTitle?: string;
  loading: boolean;
}) {
  return (
    <motion.button
      variants={itemVariants}
      whileTap={{ scale: 0.97 }}
      whileHover={{ y: -4 }}
      onClick={onClick}
      disabled={!onClick}
      className={`glass-card-premium p-4 min-w-[150px] max-w-full relative group text-left flex-shrink-0 ${onClick ? 'cursor-pointer' : 'cursor-default'}`}
    >
      {/* Glow decorativo que aparece en hover.
          FIX (sesión 23): antes -top-4 -right-4 + overflow interno →
          scrollW 164 en una tarjeta de 150 (contenido "recortado"
          aunque no se viera). Ahora el glow vive en un wrapper con
          inset-0 y pointer-events-none: decora sin empujar el
          scrollWidth del botón. */}
      <div className="absolute inset-0 overflow-hidden rounded-[inherit] pointer-events-none">
        <div className={`absolute -top-4 -right-4 size-20 ${colorClass.replace('text-', 'bg-')}/20 rounded-full blur-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-500`} />
        <div className={`absolute -bottom-2 -right-2 size-16 opacity-5 blur-2xl bg-current`} />
      </div>

      <div className="flex items-start justify-between">
        <div className={`size-10 rounded-xl bg-background/50 flex items-center justify-center mb-3 shadow-inner group-hover:scale-110 transition-transform duration-300`}>
          <Icon className={`size-5 ${colorClass} group-hover:rotate-6 transition-transform duration-300`} />
        </div>
        <ChevronRight className={`size-4 text-muted-foreground/30 transition-transform duration-300 ${onClick ? 'group-hover:translate-x-1 group-hover:text-muted-foreground/60' : 'opacity-0'}`} />
      </div>
      <div className="space-y-0.5 relative z-10">
        <p className="text-2xl font-black text-foreground tracking-tight">
          <AnimatedCounter value={value || 0} loading={loading} />
        </p>
        <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">{label}</p>
        {badge && (
          <StatBadge tone={badgeTone} title={badgeTitle}>
            {badgeTone === 'warning' && <AlertTriangle className="size-2.5 flex-shrink-0" />}
            {badgeTone === 'info' && <Egg className="size-2.5 flex-shrink-0" />}
            <span className="truncate">{badge}</span>
          </StatBadge>
        )}
      </div>
    </motion.button>
  );
}

/**
 * Botón de Acción Rápida Premium con efecto magnético
 */
function QuickActionButton({ label, icon: Icon, onClick, gradient }: any) {
  return (
    <motion.button
      variants={itemVariants}
      whileTap={{ scale: 0.92 }}
      whileHover={{ y: -6, scale: 1.02 }}
      onClick={onClick}
      className="quickaction-card flex flex-col items-center gap-3 p-4 glass-card-premium group relative overflow-hidden magnetic"
    >
      <div className={`size-12 rounded-2xl bg-gradient-to-br ${gradient} p-0.5 shadow-lg group-hover:shadow-primary/30 transition-all group-hover:rotate-6 duration-300`}>
        <div className="size-full rounded-[14px] bg-background/10 backdrop-blur-sm flex items-center justify-center group-hover:scale-110 transition-transform duration-300">
          <Plus className="size-6 text-white group-hover:rotate-90 transition-transform duration-500" />
        </div>
      </div>
      <span className="text-[11px] font-black text-foreground uppercase tracking-wider text-center leading-tight">
        {label}
      </span>
      {/* Gradiente sutil que aparece en hover */}
      <div className={`absolute inset-0 bg-gradient-to-br ${gradient} opacity-0 group-hover:opacity-[0.07] transition-opacity duration-500`} />
      {/* Línea superior brillante */}
      <div className={`absolute top-0 left-1/2 -translate-x-1/2 w-0 group-hover:w-full h-[2px] bg-gradient-to-r ${gradient} transition-all duration-500`} />
    </motion.button>
  );
}

/** Plural correcto en español: 1 reproducción / N reproducciones. */
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

// ============================================
// Componente DashboardScreen
// ============================================
export function DashboardScreen() {
  const userData = useAppStore((s) => s.userData);
  const isPremium = useAppStore((s) => s.isPremium);
  const navigate = useAppStore((s) => s.navigate);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [activities, setActivities] = useState<RecentActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statsError, setStatsError] = useState(false);

  // FIX (sesión 23): hint "desliza" — visible solo si la fila de KPIs
  // tiene overflow real (móvil). En escritorio la fila es grid sin
  // scroll, así que nunca aparece. Se re-evalúa al redimensionar.
  useEffect(() => {
    const kpi = document.querySelector('.kpi-scroll');
    const hint = document.querySelector('.kpi-scroll-hint');
    if (!kpi || !hint) return;
    const update = () => {
      const hasOverflow = kpi.scrollWidth > kpi.clientWidth + 1;
      hint.classList.toggle('opacity-100', hasOverflow && kpi.scrollLeft < 8);
    };
    update();
    kpi.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      kpi.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [loading]);

  // Lógica de Saludo
  // V5 Fase A (P8-2): devuelve la CLAVE i18n del saludo (no el literal):
  // el idioma se resuelve al renderizar con t(), así cambia en caliente
  // si el usuario conmuta el idioma desde Configuración.
  const greetingData = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return { text: 'dashboard.greetingMorning', emoji: '☀️' };
    if (hour < 18) return { text: 'dashboard.greetingAfternoon', emoji: '🌤️' };
    return { text: 'dashboard.greetingEvening', emoji: '🌙' };
  }, []);
  const { t } = useI18n();
  // V5 Fase A (P8-1): contexto de cuidador activo (banner del modo)
  const activeLoft = useLoftContextStore((s) => s.activeLoft);

  // Carga de datos: misma forma que el resto de pantallas del repo
  // (función async declarada dentro del effect). reloadKey permite
  // relanzar la carga desde el botón "Reintentar" sin exponer el
  // fetch al scope del componente.
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function loadDashboard() {
      try {
        // v4.3.0: 2 requests con propósito (KPIs + feed real) — antes
        // eran 3: stats + pigeons + captures para fabricar la
        // actividad mock.
        const [statsRes, activityRes] = await Promise.all([
          apiFetch('/api/dashboard/stats'),
          apiFetch('/api/dashboard/activity?limit=8'),
        ]);
        if (cancelled) return;

        if (statsRes.ok) {
          setStats(await statsRes.json());
        } else {
          // 401/5xx/red: la UI debe decirlo honestamente (offline en
          // Cuba es el caso normal, no la excepción)
          setStatsError(true);
        }

        if (activityRes.ok) {
          const items: RecentActivityItem[] = await activityRes.json();
          if (!cancelled) setActivities(Array.isArray(items) ? items : []);
        } else if (!cancelled) {
          setActivities([]);
        }
      } catch (err) {
        console.error(err);
        if (!cancelled) setStatsError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadDashboard();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  // Reintento (desde el evento del botón, no del effect): relanza la
  // carga volviendo a disparar el effect
  const retryDashboard = useCallback(() => {
    setLoading(true);
    setStatsError(false);
    setReloadKey((k) => k + 1);
  }, []);

  // Con la API caída, los KPIs muestran esqueleto ("---") y no un 0
  // que mentiría sobre el palomar
  const kpiLoading = loading || (statsError && !stats);

  // Insight re-priorizado (v4.3.0): lo más urgente primero
  const insight = useMemo(() => {
    if (!stats) return null;
    const n = (v: number | undefined) => v ?? 0;
    if (n(stats.overdueHatches) > 0) {
      return {
        icon: AlertTriangle,
        iconClass: 'text-amber-400',
        bg: 'linear-gradient(135deg, oklch(0.78 0.16 70 / 0.3), oklch(0.65 0.20 55 / 0.3))',
        text: `Tienes ${plural(n(stats.overdueHatches), 'una eclosión atrasada', `${n(stats.overdueHatches)} eclosiones atrasadas`)}: la fecha esperada ya pasó. Actualiza la cría para registrar los nacimientos.`,
        cta: 'Ver crías' as const,
      };
    }
    if (n(stats.upcomingHatches) > 0) {
      const upcoming = n(stats.upcomingHatches);
      return {
        icon: Egg,
        iconClass: 'text-neon-cyan',
        bg: 'linear-gradient(135deg, oklch(0.55 0.25 295 / 0.3), oklch(0.65 0.29 350 / 0.3))',
        text: `¡${plural(upcoming, 'Una eclosión esperada', `${upcoming} eclosiones esperadas`)} esta semana! Prepara el nido para la llegada de los pichones.`,
        cta: 'Ver crías' as const,
      };
    }
    if (n(stats.activeBreedings) > 0) {
      return {
        icon: TrendingUp,
        iconClass: 'text-neon-cyan',
        bg: 'linear-gradient(135deg, oklch(0.55 0.25 295 / 0.3), oklch(0.65 0.29 350 / 0.3))',
        text: `Tienes ${n(stats.activeBreedings)} ${plural(n(stats.activeBreedings), 'reproducción', 'reproducciones')} en curso. ¡Revisa los huevos!`,
      };
    }
    if (n(stats.activeTreatments) > 0) {
      return {
        icon: Pill,
        iconClass: 'text-neon-cyan',
        bg: 'linear-gradient(135deg, oklch(0.55 0.25 295 / 0.3), oklch(0.65 0.29 350 / 0.3))',
        text: `Hay ${n(stats.activeTreatments)} ${plural(n(stats.activeTreatments), 'tratamiento activo', 'tratamientos activos')}. Mantén el seguimiento médico al día.`,
      };
    }
    if (n(stats.capturesThisMonth) > 0) {
      return {
        icon: Target,
        iconClass: 'text-neon-cyan',
        bg: 'linear-gradient(135deg, oklch(0.55 0.25 295 / 0.3), oklch(0.65 0.29 350 / 0.3))',
        text: `${n(stats.capturesThisMonth)} ${plural(n(stats.capturesThisMonth), 'captura', 'capturas')} este mes. ¡Buen rendimiento de tus seductores!`,
      };
    }
    return {
      icon: Bird,
      iconClass: 'text-neon-cyan',
      bg: 'linear-gradient(135deg, oklch(0.55 0.25 295 / 0.3), oklch(0.65 0.29 350 / 0.3))',
      text: `Tu palomar tiene ${n(stats.totalPigeons)} ${plural(n(stats.totalPigeons), 'ave registrada', 'aves registradas')}. Considera iniciar una nueva reproducción.`,
    };
  }, [stats]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen pb-32 screen-bottom-pad relative"
    >
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-60 pointer-events-none" />

      {/* ============================================
          V5 Fase A (P8-1): banner del modo cuidador — cuando el usuario
          opera sobre el palomar de un dueño, el dashboard lo declara
          arriba de todo (conexión requerida para capturas; el resto de
          los módulos siguen mostrando SU propio palomar en este bloque).
          ============================================ */}
      {activeLoft && (
        <div className="mx-5 sm:mx-8 lg:mx-12 mt-4 rounded-2xl border border-violet-500/30 bg-violet-500/10 px-4 py-3 flex items-center gap-3">
          <Users className="size-4 text-violet-400 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-black text-violet-400 truncate">
              {t('team.collaborating', { name: activeLoft.ownerUsername })}
            </p>
            <p className="text-[9px] font-bold text-muted-foreground">
              {t('team.collaboratingOnline')}
            </p>
          </div>
        </div>
      )}

      {/* Cabecera Premium "Statify Branding" */}
      <div className="px-5 sm:px-8 lg:px-12 pt-8 pb-4 flex items-center justify-between relative z-10">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <motion.h2
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
              className="text-sm font-black text-muted-foreground uppercase tracking-[0.2em]"
            >
              {t(greetingData.text)} {greetingData.emoji}
            </motion.h2>
            {/* v4.3.0: el sello PRIME solo aparece con licencia activa —
                antes se mostraba siempre, dijera la verdad o no */}
            {isPremium && (
              <Badge variant="secondary" className="bg-primary/10 text-primary border-none text-[8px] font-black uppercase px-1.5 py-0 glow-pulse neon-magenta">PRIME</Badge>
            )}
          </div>
          <motion.h1
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-3xl font-black text-foreground tracking-tighter"
          >
            {userData?.username || t('dashboard.userFallback')}
          </motion.h1>
        </div>
        <div className="flex items-center gap-2">
          {/* v4.3.0: acceso a la suscripción con icono honesto — antes una
              campana con punto rojo falso de "notificaciones sin leer" que
              llevaba a la licencia. Las notificaciones reales viven en el
              botón del header (F8). */}
          <motion.button
            whileTap={{ scale: 0.9 }}
            whileHover={{ scale: 1.08, rotate: 5 }}
            onClick={() => navigate('licencia')}
            className="size-10 rounded-xl glass-card-premium flex items-center justify-center relative group"
            aria-label="Suscripción y licencia"
          >
            <Crown className="size-5 text-foreground/70 group-hover:text-primary transition-colors" />
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.9 }}
            whileHover={{ scale: 1.08 }}
            onClick={() => navigate('configuracion')}
            className="size-10 rounded-xl p-0.5 group holo-border"
            style={{ background: 'linear-gradient(135deg, oklch(0.65 0.29 350), oklch(0.55 0.25 295))' }}
            aria-label="Configuración y perfil"
          >
            <div className="size-full rounded-[10px] bg-background/20 backdrop-blur-sm flex items-center justify-center overflow-hidden group-hover:rotate-12 transition-transform duration-300">
               <User className="size-5 text-white" />
            </div>
          </motion.button>
        </div>
      </div>

      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="show"
        className="space-y-8 mt-4"
      >
        {/* Rediseño web (sesión 22): en escritorio el dashboard fluye en 2
            zonas — grid principal (KPIs + acciones) y columna lateral
            (actividad + insight). En móvil dashboard-grid es block: el
            orden del DOM se mantiene exactamente igual. */}
        <div className="dashboard-grid">
          {/* Zona principal */}
          <div className="space-y-8">
            {/* KPI Section - Horizontal Scroll (grid en escritorio) */}
            <section>
              <div className="px-5 sm:px-8 lg:px-12 mb-3 flex items-center justify-between">
                <h3 className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                  <LayoutGrid className="size-3" /> {t('dashboard.resumenGlobal')}
                </h3>
              </div>
              <div className="kpi-scroll flex gap-3 px-5 sm:px-8 lg:px-12 overflow-x-auto no-scrollbar pb-4">
                <StatCard
                  label={t('dashboard.kpi.pigeons')}
                  value={stats?.totalPigeons || 0}
                  icon={Bird}
                  colorClass="text-blue-500"
                  loading={kpiLoading}
                  onClick={() => navigate('mi-palomar')}
                />
                <StatCard
                  label={t('dashboard.kpi.breeding')}
                  value={stats?.activeBreedings || 0}
                  icon={Heart}
                  colorClass="text-pink-500"
                  loading={kpiLoading}
                  onClick={() => navigate('reproduccion')}
                  badge={
                    (stats?.overdueHatches ?? 0) > 0
                      ? plural(stats?.overdueHatches ?? 0, '1 atrasada', `${stats?.overdueHatches} atrasadas`)
                      : (stats?.upcomingHatches ?? 0) > 0
                        ? plural(stats?.upcomingHatches ?? 0, '1 eclosión', `${stats?.upcomingHatches} eclosiones`)
                        : null
                  }
                  badgeTone={(stats?.overdueHatches ?? 0) > 0 ? 'warning' : 'info'}
                  badgeTitle={
                    (stats?.overdueHatches ?? 0) > 0
                      ? 'La fecha de eclosión esperada ya pasó — revisa la cría'
                      : 'Eclosiones esperadas en los próximos 7 días'
                  }
                />
                <StatCard
                  label={t('dashboard.kpi.health')}
                  value={stats?.activeTreatments || 0}
                  icon={Pill}
                  colorClass="text-orange-500"
                  loading={kpiLoading}
                  onClick={() => navigate('tratamientos')}
                />
                <StatCard
                  label={t('dashboard.kpi.captures')}
                  value={stats?.capturesThisMonth || 0}
                  icon={Target}
                  colorClass="text-cyan-500"
                  loading={kpiLoading}
                  onClick={() => navigate('capturas')}
                />
              </div>
              {/* FIX (sesión 23): guía de scroll en móvil — 4 KPIs no caben
                  en 375px y la fila corta "Capturas" a la mitad sin aviso.
                  El fade + "desliza" solo aparece si realmente hay overflow
                  (JS abajo mide y añade la clase). En escritorio la fila es
                  grid y nunca se muestra. */}
              <div className="kpi-scroll-hint px-5 sm:px-8 lg:px-12 flex items-center justify-end gap-1 -mt-3 mb-1 opacity-0 transition-opacity pointer-events-none">
                <span className="text-[8px] font-black uppercase tracking-widest text-muted-foreground/60">desliza</span>
                <ChevronRight className="size-3 text-muted-foreground/60" />
              </div>
            </section>

            {/* Quick Actions Grid */}
            <section className="px-5 sm:px-8 lg:px-12 relative z-10">
              <div className="mb-4">
                <h3 className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                  <Zap className="size-3 text-primary animate-pulse" /> {t('dashboard.quickActions')}
                </h3>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <QuickActionButton
                  label={t('dashboard.qa.registerPigeon')}
                  icon={Bird}
                  onClick={() => navigate('mi-palomar-add')}
                  gradient="from-blue-600 to-indigo-600"
                />
                <QuickActionButton
                  label={t('dashboard.qa.newBreeding')}
                  icon={Heart}
                  onClick={() => navigate('reproduccion-add')}
                  gradient="from-pink-600 to-rose-600"
                />
                <QuickActionButton
                  label={t('dashboard.qa.treatment')}
                  icon={Pill}
                  onClick={() => navigate('tratamientos-add')}
                  gradient="from-orange-600 to-amber-600"
                />
                {/* V5 Fase G (P5): acceso al copiloto IA desde el dashboard */}
                <QuickActionButton
                  label={t('copilot.title')}
                  icon={Bot}
                  onClick={() => navigate('copiloto')}
                  gradient="from-violet-600 to-fuchsia-600"
                />
              </div>
            </section>
          </div>

          {/* Zona lateral (escritorio): actividad + insights */}
          <div className="dashboard-col-side space-y-8">
            {/* Recent Activity Feed — real (v4.3.0) */}
            <section className="px-5 sm:px-8 lg:px-12 relative z-10">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                  <Activity className="size-3 text-success" /> {t('dashboard.recentActivity')}
                </h3>
                <button
                  onClick={() => navigate('estadisticas')}
                  className="text-[9px] font-black text-primary uppercase tracking-widest hover:underline"
                >
                  {t('dashboard.viewAll')}
                </button>
              </div>
              <div className="glass-card overflow-hidden">
                <div className="divide-y divide-border/20">
                  {loading ? (
                    Array(3).fill(0).map((_, i) => (
                      <div key={i} className="p-4 flex items-center gap-4 animate-pulse">
                        <div className="size-10 rounded-xl bg-muted" />
                        <div className="space-y-2 flex-1">
                          <div className="h-3 bg-muted rounded w-3/4" />
                          <div className="h-2 bg-muted rounded w-1/4" />
                        </div>
                      </div>
                    ))
                  ) : activities.length > 0 ? (
                    activities.map((item) => {
                      const meta = ACTIVITY_META[item.kind] ?? ACTIVITY_META.pigeon;
                      const Icon = meta.icon;
                      return (
                        <motion.button
                          key={item.id}
                          whileHover={{ backgroundColor: 'rgba(var(--primary-rgb), 0.04)' }}
                          whileTap={{ scale: 0.98 }}
                          onClick={() => meta.open(item.itemId)}
                          className="w-full p-4 flex items-center gap-4 transition-colors text-left"
                        >
                          <div className={`size-10 rounded-xl bg-gradient-to-br ${meta.gradient} flex items-center justify-center shrink-0 shadow-sm shadow-inner`}>
                            <Icon className={`size-5 ${meta.color}`} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-foreground truncate">{item.text}</p>
                            <p className="text-[9px] font-bold text-muted-foreground uppercase mt-0.5 tracking-wider">{timeAgo(item.at)}</p>
                          </div>
                          <ChevronRight className="size-4 text-muted-foreground/30" />
                        </motion.button>
                      );
                    })
                  ) : (
                    <div className="p-8 text-center space-y-2">
                      <Clock className="size-8 text-muted-foreground/20 mx-auto" />
                      <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Tu historial está vacío</p>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Insight Inteligente — cuando SÍ hay datos */}
            {insight && (stats?.totalPigeons ?? 0) > 0 && !loading && (
              <section className="px-5 sm:px-8 lg:px-12 relative z-10">
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="glass-card-premium rounded-3xl p-5 relative overflow-hidden holo-border"
                >
                  <div className="flex items-start gap-4 relative z-10">
                    <div className="size-12 rounded-2xl flex items-center justify-center shrink-0 neon-violet"
                      style={{ background: insight.bg }}
                    >
                      <insight.icon className={`size-6 ${insight.iconClass}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1">Insight del Palomar</h4>
                      <p className="text-sm font-bold text-foreground leading-snug">
                        {insight.text}
                      </p>
                      {insight.cta && (
                        <Button
                          onClick={() => navigate('reproduccion')}
                          className="mt-3 btn-auto bg-primary/15 text-primary hover:bg-primary/25 border border-primary/30 font-black text-[9px] uppercase tracking-widest rounded-xl h-8 px-4"
                        >
                          {insight.cta}
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="absolute -bottom-4 -right-4 size-24 rounded-full blur-2xl opacity-50"
                    style={{ background: 'oklch(0.65 0.29 350 / 0.3)' }} />
                </motion.div>
              </section>
            )}
          </div>
        </div>

        {/* Promo / Insight Card — cuando NO hay palomas (stats cargó pero totalPigeons = 0) */}
        {stats && stats.totalPigeons === 0 && !loading && (
          <section className="px-5 sm:px-8 lg:px-12 relative z-10">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              whileHover={{ scale: 1.02 }}
              className="bg-gradient-to-br from-primary to-secondary rounded-3xl p-6 text-white shadow-2xl shadow-primary/20 relative overflow-hidden"
            >
              <div className="relative z-10">
                <h4 className="text-lg font-black tracking-tight mb-1">Potencia tu Palomar</h4>
                <p className="text-xs text-white/80 leading-relaxed font-medium mb-4">Empieza a registrar tus mejores aves para desbloquear el análisis inteligente y el seguimiento de cría avanzado.</p>
                <Button
                  onClick={() => navigate('mi-palomar-add')}
                  className="btn-auto bg-white text-primary hover:bg-white/90 font-black text-[10px] uppercase tracking-widest rounded-xl h-10 px-6 shadow-xl"
                >
                  Registrar mi primera ave
                </Button>
              </div>
              <Bird className="absolute -bottom-6 -right-6 size-32 text-white/10 rotate-12" />
              <div className="absolute top-0 right-0 size-32 bg-white/5 rounded-full blur-3xl -mr-10 -mt-10" />
            </motion.div>
          </section>
        )}

        {/* v4.3.0: la API falló (offline/500) — decirlo y ofrecer reintento.
            Antes este hueco mostraba "Registra tu primera paloma", que era
            falso cuando el problema era la conexión. */}
        {statsError && !loading && (
          <section className="px-5 sm:px-8 lg:px-12 relative z-10">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="glass-card-premium rounded-3xl p-5 relative overflow-hidden"
            >
              <div className="flex items-start gap-4 relative z-10">
                <div className="size-12 rounded-2xl flex items-center justify-center shrink-0"
                  style={{ background: 'linear-gradient(135deg, oklch(0.75 0.18 55 / 0.3), oklch(0.65 0.24 25 / 0.3))' }}
                >
                  <RefreshCw className="size-6 text-amber-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <h4 className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1">Sin conexión con el servidor</h4>
                  <p className="text-sm font-bold text-foreground leading-snug">
                    No se pudo cargar el resumen de tu palomar. Comprueba tu conexión e inténtalo de nuevo.
                  </p>
                  <Button
                    onClick={retryDashboard}
                    className="mt-3 btn-auto bg-primary/15 text-primary hover:bg-primary/25 border border-primary/30 font-black text-[9px] uppercase tracking-widest rounded-xl h-8 px-4"
                  >
                    Reintentar
                  </Button>
                </div>
              </div>
            </motion.div>
          </section>
        )}
      </motion.div>
    </motion.div>
  );
}
