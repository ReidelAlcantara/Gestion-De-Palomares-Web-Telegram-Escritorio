// ============================================
// DASHBOARD SCREEN - "Statify Prime" Dashboard - PalomaGest
// Centro de control principal con estética premium.
// Muestra KPIs globales, acciones inteligentes y actividad reciente.
//
// Diseño: Glassmorphism, Gradientes vivos, Animaciones Spring & Stagger.
// ============================================
'use client';

import { useMemo, useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useInView, useMotionValue, useTransform, animate } from 'framer-motion';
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
  Bell,
  User,
  LayoutGrid,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppStore, type Screen } from '@/store/app-store';
import { apiFetch } from '@/lib/api';
import { Badge } from '@/components/ui/badge';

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
// Tipos
// ============================================
interface DashboardStats {
  totalPigeons: number;
  activePigeons: number;
  activeBreedings: number;
  recentTreatments: number;
  capturesThisMonth: number;
}

interface RecentActivityItem {
  text: string;
  time: string;
  icon: React.ElementType;
  color: string;
  gradient: string;
  screen?: Screen;
  itemId?: string;
}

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

/**
 * Tarjeta de KPI Global Premium
 */
function StatCard({ label, value, icon: Icon, colorClass, delay = 0, loading }: any) {
  return (
    <motion.div
      variants={itemVariants}
      whileTap={{ scale: 0.97 }}
      whileHover={{ y: -4 }}
      className="flex-shrink-0 glass-card-premium p-4 min-w-[150px] relative overflow-hidden group"
    >
      {/* Glow decorativo que aparece en hover */}
      <div className={`absolute -top-4 -right-4 size-20 ${colorClass.replace('text-', 'bg-')}/20 rounded-full blur-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-500`} />

      <div className={`size-10 rounded-xl bg-background/50 flex items-center justify-center mb-3 shadow-inner group-hover:scale-110 transition-transform duration-300`}>
        <Icon className={`size-5 ${colorClass} group-hover:rotate-6 transition-transform duration-300`} />
      </div>
      <div className="space-y-0.5 relative z-10">
        <p className="text-2xl font-black text-foreground tracking-tight">
          <AnimatedCounter value={value || 0} loading={loading} />
        </p>
        <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">{label}</p>
      </div>
      <div className={`absolute -bottom-2 -right-2 size-16 opacity-5 blur-2xl bg-current`} />
    </motion.div>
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

// ============================================
// Componente DashboardScreen
// ============================================
export function DashboardScreen() {
  const userData = useAppStore((s) => s.userData);
  const navigate = useAppStore((s) => s.navigate);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [activities, setActivities] = useState<RecentActivityItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Lógica de Saludo
  const greetingData = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return { text: 'Buenos días', emoji: '☀️' };
    if (hour < 18) return { text: 'Buenas tardes', emoji: '🌤️' };
    return { text: 'Buenas noches', emoji: '🌙' };
  }, []);

  useEffect(() => {
    async function loadDashboard() {
      try {
        const statsRes = await apiFetch('/api/dashboard/stats');
        if (statsRes.ok) setStats(await statsRes.json());

        // Mock Activity for richer UI feel (simulando logs de DB).
        // v4.2.0 (auditoría M5): eliminadas las 2 requests muertas
        // (breedings/treatments se pedían y jamás se usaban — 2 llamadas
        // desperdiciadas por cada visita al dashboard)
        const [pigeonsRes, capturesRes] = await Promise.all([
          apiFetch('/api/pigeons?limit=5'),
          apiFetch('/api/captures?limit=3'),
        ]);

        const list: RecentActivityItem[] = [];
        // Combinar y simplificar para el dashboard
        if (pigeonsRes.ok) {
          const pigeons = await pigeonsRes.json();
          pigeons.slice(0, 2).forEach((p: any) => list.push({
            text: `Registro de ${p.name}`,
            time: 'Hace poco',
            icon: Bird,
            color: 'text-blue-500',
            gradient: 'from-blue-500/20 to-indigo-500/20',
            screen: 'mi-palomar-profile' as Screen,
            itemId: p.id,
          }));
        }
        if (capturesRes.ok) {
          const captures = await capturesRes.json();
          captures.slice(0, 1).forEach((c: any) => list.push({
            text: `Nueva Captura: ${c.capturedName}`,
            time: 'Hoy',
            icon: Target,
            color: 'text-cyan-500',
            gradient: 'from-cyan-500/20 to-teal-500/20',
            screen: 'capturas-detail' as Screen,
            itemId: c.id,
          }));
        }
        setActivities(list.slice(0, 5));
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    loadDashboard();
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen pb-32 screen-bottom-pad relative"
    >
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-60 pointer-events-none" />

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
              {greetingData.text} {greetingData.emoji}
            </motion.h2>
            <Badge variant="secondary" className="bg-primary/10 text-primary border-none text-[8px] font-black uppercase px-1.5 py-0 glow-pulse neon-magenta">PRIME</Badge>
          </div>
          <motion.h1
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-3xl font-black text-foreground tracking-tighter"
          >
            {userData?.username || 'Palomero'}
          </motion.h1>
        </div>
        <div className="flex items-center gap-2">
          <motion.button
            whileTap={{ scale: 0.9 }}
            whileHover={{ scale: 1.08, rotate: 5 }}
            onClick={() => navigate('licencia')}
            className="size-10 rounded-xl glass-card-premium flex items-center justify-center relative group"
            aria-label="Suscripción y licencia"
          >
            <Bell className="size-5 text-foreground/70 group-hover:text-primary transition-colors" />
            <div className="absolute top-2.5 right-2.5 size-2 bg-primary rounded-full border-2 border-background breathe" />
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
                  <LayoutGrid className="size-3" /> Resumen Global
                </h3>
              </div>
              <div className="kpi-scroll flex gap-3 px-5 sm:px-8 lg:px-12 overflow-x-auto no-scrollbar pb-4">
                <StatCard
                  label="Palomas"
                  value={stats?.totalPigeons || 0}
                  icon={Bird}
                  colorClass="text-blue-500"
                  loading={loading}
                />
                <StatCard
                  label="En Cría"
                  value={stats?.activeBreedings || 0}
                  icon={Heart}
                  colorClass="text-pink-500"
                  loading={loading}
                />
                <StatCard
                  label="Salud"
                  value={stats?.recentTreatments || 0}
                  icon={Pill}
                  colorClass="text-orange-500"
                  loading={loading}
                />
                <StatCard
                  label="Capturas"
                  value={stats?.capturesThisMonth || 0}
                  icon={Target}
                  colorClass="text-cyan-500"
                  loading={loading}
                />
              </div>
            </section>

            {/* Quick Actions Grid */}
            <section className="px-5 sm:px-8 lg:px-12 relative z-10">
              <div className="mb-4">
                <h3 className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                  <Zap className="size-3 text-primary animate-pulse" /> Acciones Inteligentes
                </h3>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <QuickActionButton
                  label="Registrar Paloma"
                  icon={Bird}
                  onClick={() => navigate('mi-palomar-add')}
                  gradient="from-blue-600 to-indigo-600"
                />
                <QuickActionButton
                  label="Nueva Cría"
                  icon={Heart}
                  onClick={() => navigate('reproduccion-add')}
                  gradient="from-pink-600 to-rose-600"
                />
                <QuickActionButton
                  label="Tratamiento"
                  icon={Pill}
                  onClick={() => navigate('tratamientos-add')}
                  gradient="from-orange-600 to-amber-600"
                />
              </div>
            </section>
          </div>

          {/* Zona lateral (escritorio): actividad + insights */}
          <div className="dashboard-col-side space-y-8">
            {/* Recent Activity Feed */}
            <section className="px-5 sm:px-8 lg:px-12 relative z-10">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                  <Activity className="size-3 text-success" /> Actividad Reciente
                </h3>
                <button
                  onClick={() => navigate('estadisticas')}
                  className="text-[9px] font-black text-primary uppercase tracking-widest hover:underline"
                >
                  Ver Todo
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
                    activities.map((item, i) => (
                      <motion.button
                        key={i}
                        whileHover={{ backgroundColor: 'rgba(var(--primary-rgb), 0.04)' }}
                        whileTap={{ scale: 0.98 }}
                        onClick={() => {
                          if (item.itemId && item.screen) {
                            // Si es una paloma, seleccionarla y navegar al perfil
                            if (item.screen === 'mi-palomar-profile') {
                              useAppStore.getState().setSelectedPigeonId(item.itemId!);
                            }
                            navigate(item.screen);
                          } else if (item.screen) {
                            navigate(item.screen);
                          }
                        }}
                        className="w-full p-4 flex items-center gap-4 transition-colors text-left"
                      >
                        <div className={`size-10 rounded-xl bg-gradient-to-br ${item.gradient} flex items-center justify-center shrink-0 shadow-sm shadow-inner`}>
                          <item.icon className={`size-5 ${item.color}`} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-foreground truncate">{item.text}</p>
                          <p className="text-[9px] font-bold text-muted-foreground uppercase mt-0.5 tracking-wider">{item.time}</p>
                        </div>
                        <ChevronRight className="size-4 text-muted-foreground/30" />
                      </motion.button>
                    ))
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
            {stats && (stats.totalPigeons ?? 0) > 0 && !loading && (
              <section className="px-5 sm:px-8 lg:px-12 relative z-10">
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="glass-card-premium rounded-3xl p-5 relative overflow-hidden holo-border"
                >
                  <div className="flex items-start gap-4 relative z-10">
                    <div className="size-12 rounded-2xl flex items-center justify-center shrink-0 neon-violet"
                      style={{ background: 'linear-gradient(135deg, oklch(0.55 0.25 295 / 0.3), oklch(0.65 0.29 350 / 0.3))' }}
                    >
                      <TrendingUp className="size-6 text-neon-cyan" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1">Insight del Palomar</h4>
                      <p className="text-sm font-bold text-foreground leading-snug">
                        {(stats.activeBreedings ?? 0) > 0
                          ? `Tienes ${stats.activeBreedings} reproducción${stats.activeBreedings !== 1 ? 'es' : ''} en curso. ¡Revisa los huevos!`
                          : (stats.recentTreatments ?? 0) > 0
                            ? `Hay ${stats.recentTreatments} tratamiento(s) activo(s). Mantén el seguimiento médico al día.`
                            : (stats.capturesThisMonth ?? 0) > 0
                              ? `${stats.capturesThisMonth} captura(s) este mes. ¡Buen rendimiento de tus seductores!`
                              : `Tu palomar tiene ${stats.totalPigeons} ave(s) registrada(s). Considera iniciar una nueva reproducción.`}
                      </p>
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

        {/* Fallback Insight — cuando los stats no cargaron (API falló) */}
        {!stats && !loading && (
          <section className="px-5 sm:px-8 lg:px-12 relative z-10">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="glass-card-premium rounded-3xl p-5 relative overflow-hidden"
            >
              <div className="flex items-start gap-4 relative z-10">
                <div className="size-12 rounded-2xl flex items-center justify-center shrink-0"
                  style={{ background: 'linear-gradient(135deg, oklch(0.82 0.20 85 / 0.3), oklch(0.65 0.29 350 / 0.3))' }}
                >
                  <Zap className="size-6 text-neon-cyan" />
                </div>
                <div className="flex-1 min-w-0">
                  <h4 className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1">Bienvenido a PalomaGest</h4>
                  <p className="text-sm font-bold text-foreground leading-snug">
                    Tu plataforma integral de gestión de palomares. Registra tu primera paloma para comenzar a usar todas las funciones.
                  </p>
                  <Button
                    onClick={() => navigate('mi-palomar-add')}
                    className="mt-3 btn-auto btn-neon text-white font-black text-[10px] uppercase tracking-widest rounded-xl h-9 px-5"
                  >
                    Registrar Paloma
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

// ============================================
// Utilidad Formateo (Mock simplification)
// ============================================
function formatDate(dateStr: string): string {
  return "Reciente";
}
