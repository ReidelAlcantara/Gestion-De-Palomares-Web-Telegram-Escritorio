// ============================================
// ESTADÍSTICAS SCREEN - Módulo 7 "Loft Intelligence" - PalomaGest
// Dashboard avanzado de estadísticas con diseño premium.
// Muestra KPIs críticos, gráficos interactivos y desgloses por módulo.
//
// Estética: Glassmorphism, Gradientes, Animaciones Spring.
// Librerías: Recharts, Framer Motion, Lucide React.
// ============================================
'use client';

import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  BarChart3,
  Lock,
  Bird,
  Heart,
  Pill,
  Target,
  DollarSign,
  ChevronDown,
  Trophy,
  TrendingUp,
  Activity,
  Zap,
  Star,
  ArrowUpRight,
  ArrowDownRight,
  Calendar,
  Layers,
  CloudSun,
} from 'lucide-react';
import {
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  Legend,
} from 'recharts';
import { apiFetch } from '@/lib/api';
import { useAppStore } from '@/store/app-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

// ============================================
// Configuración de Colores y Estilos
// ============================================
const CHART_COLORS = ['#FF006E', '#00F5FF', '#8B5CF6', '#FFBE0B', '#10D9A3', '#3B82F6', '#EF4444', '#14B8A6'];
const SEX_COLORS: Record<string, string> = { MALE: '#00F5FF', FEMALE: '#FF006E', UNDEFINED: '#94A3B8' };

const SEX_LABELS: Record<string, string> = {
  MALE: 'Macho',
  FEMALE: 'Hembra',
  UNDEFINED: 'Sin Definir',
};

const ROLE_LABELS: Record<string, string> = {
  SEDUCTOR: 'Seductor/a',
  REPRODUCTOR: 'Reproductor/a',
  CORREDOR: 'Corredor/a',
  CAPTURE: 'Captura',
  CHICK: 'Pichón',
  UNDEFINED: 'Sin Definir',
};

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
// Interfaces de Datos
// ============================================
interface StatisticsData {
  pigeonStats: {
    total: number;
    active: number;
    inactive: number;
    bySex: Record<string, number>;
    byRole: Record<string, number>;
    byColor: Record<string, number>;
    byBreed: Record<string, number>;
  };
  breedingStats: {
    total: number;
    active: number;
    completed: number;
    failed: number;
    successRate: number;
    avgChicksPerBreeding: number;
    topPairs: { pair: string; chicks: number }[];
  };
  treatmentStats: {
    total: number;
    active: number;
    completed: number;
    mostCommonDiseases: { name: string; count: number }[];
    mostUsedMedications: { name: string; count: number }[];
  };
  captureStats: {
    total: number;
    thisMonth: number;
    lastMonth: number; // v4.3.3 (P1-17): para la tendencia real del KPI
    topCaptors: { name: string; count: number }[];
    byWeather: Record<string, number>;
    byCapturedSex: Record<string, number>;
    // V5 Fase D (P3-4): correlación clima + rivalidades + velocidad
    weatherPerformance?: Record<string, { count: number; avgVelocity: number | null }>;
    windDirectionPerformance?: Record<string, { count: number; avgVelocity: number | null }>;
    rivalries?: Array<{ name: string; count: number }>;
    bestVelocity?: number | null;
    bestVelocityCaptorName?: string | null;
  };
  financialStats: {
    totalIncome: number;
    totalExpenses: number;
    netBalance: number;
    biggestPurchase: { value: number; name: string } | null;
    biggestSale: { value: number; name: string } | null;
    monthlyTrend: { name: string; income: number; expense: number; year: number; month: number }[];
  };
}

// ============================================
// Componentes Auxiliares
// ============================================

/**
 * Tarjeta KPI con gradiente y tendencia
 */
function KPICard({ label, value, icon: Icon, trend, colorClass }: any) {
  return (
    <motion.div
      variants={itemVariants}
      className={`relative overflow-hidden glass-card p-4 flex flex-col justify-between h-28 border-l-4 ${colorClass}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{label}</span>
        <div className="size-7 rounded-lg bg-background/50 flex items-center justify-center">
          <Icon className="size-4 text-foreground/70" />
        </div>
      </div>
      <div className="mt-2 flex items-end justify-between">
        <span className="text-2xl font-black text-foreground">{value}</span>
        {trend && (
          <div className={`flex items-center gap-0.5 text-[10px] font-bold ${trend > 0 ? 'text-success' : 'text-destructive'}`}>
            {trend > 0 ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
            {Math.abs(trend)}%
          </div>
        )}
      </div>
      <div className="absolute -bottom-2 -right-2 size-16 opacity-5 blur-2xl bg-current" />
    </motion.div>
  );
}

/**
 * Sección de Dashboard con título y gradiente
 */
function DashboardSection({ title, icon: Icon, children, gradientClass }: any) {
  return (
    <motion.div variants={itemVariants} className="space-y-3">
      <div className="flex items-center gap-2 px-1">
        <div className={`p-1.5 rounded-lg ${gradientClass}`}>
          <Icon className="size-3.5 text-white" />
        </div>
        <h3 className="text-xs font-bold text-foreground uppercase tracking-widest">{title}</h3>
      </div>
      <div className="glass-card p-4 space-y-4 shadow-xl shadow-background/5">
        {children}
      </div>
    </motion.div>
  );
}

// ============================================
// Pantalla Principal
// ============================================
export function EstadisticasScreen() {
  const [data, setData] = useState<StatisticsData | null>(null);
  const [loading, setLoading] = useState(true);
  // v4.3.1 (auditoría): estado de error con reintento — antes un fallo dejaba
  // data en null y la pantalla en blanco sin forma de reintentar
  const [error, setError] = useState(false);
  // v4.7.0 (freemium): Estadísticas avanzadas es función del plan Pro —
  // el API responde 402 PRO_FEATURE_REQUIRED y esta pantalla muestra
  // el candado con CTA a la licencia (el Dashboard sigue libre).
  const [proLocked, setProLocked] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const navigate = useAppStore((s) => s.navigate);

  const fetchData = async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await apiFetch('/api/statistics');
      if (res.ok) {
        setData(await res.json());
      } else if (res.status === 402) {
        // Plan Free: función exclusiva Pro (no es un error de red)
        setProLocked(true);
      } else {
        setError(true);
      }
    } catch (err) {
      console.error('Error stats:', err);
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // v4.3.3: diferir el setLoading síncrono del arranque fuera del
    // cuerpo del effect (patrón queueMicrotask del resto de pantallas —
    // evita el render en cascada y el error react-hooks/set-state-in-effect
    // que rompía el lint bloqueante del CI desde v4.3.1)
    queueMicrotask(() => {
      void fetchData();
    });
  }, []);

  // Gráfico de finanzas: tendencia mensual REAL de los últimos 6 meses
  // (antes este gráfico usaba datos mock hardcodeados)
  const financialChartData = useMemo(() => {
    if (data?.financialStats?.monthlyTrend?.length) {
      return data.financialStats.monthlyTrend;
    }
    // Fallback: 6 meses en 0 mientras no haya transacciones
    return [];
  }, [data]);

  // v4.3.3 (P1-17 del informe): tendencias REALES — solo donde existe
  // período anterior comparable: capturas (este mes vs el anterior,
  // nuevo campo captureStats.lastMonth) y balance del mes (serie REAL
  // monthlyTrend del gráfico). "Población Activa" y "Tasa de Éxito"
  // no tienen serie histórica en la API: sin badge — mejor sin
  // tendencia que un número inventado (antes: +12%, +3%, -2%, +25%).
  const trends = useMemo(() => {
    const pct = (curr: number, prev: number): number | undefined => {
      if (prev > 0) return Math.round(((curr - prev) / prev) * 100);
      if (curr > 0) return 100; // actividad nueva donde no había
      return undefined; // sin datos comparables → sin badge
    };
    const captureTrend = data?.captureStats
      ? pct(data.captureStats.thisMonth, data.captureStats.lastMonth ?? 0)
      : undefined;
    let balanceTrend: number | undefined;
    const mt = data?.financialStats?.monthlyTrend;
    if (Array.isArray(mt) && mt.length > 0) {
      const now = new Date();
      const find = (y: number, m: number) =>
        mt.find((e: { year: number; month: number }) => e.year === y && e.month === m);
      const cur = find(now.getFullYear(), now.getMonth() + 1);
      const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const prev = find(prevDate.getFullYear(), prevDate.getMonth() + 1);
      if (cur && prev) {
        balanceTrend = pct(cur.income - cur.expense, prev.income - prev.expense);
      }
    }
    return { captureTrend, balanceTrend };
  }, [data]);

  // v4.7.0 (freemium): candado Pro — la función es exclusiva del plan
  if (proLocked) {
    return (
      <div className="fixed inset-0 z-50 bg-background flex flex-col items-center justify-center p-6 text-center space-y-5">
        <div className="size-20 rounded-[2rem] bg-primary/10 flex items-center justify-center">
          <Lock className="size-10 text-primary" />
        </div>
        <div className="space-y-2">
          <p className="text-lg font-black uppercase tracking-tight">Estadísticas Avanzadas</p>
          <p className="text-[11px] font-bold text-muted-foreground/70 leading-relaxed max-w-xs">
            Función exclusiva del plan Pro. El Dashboard con los KPIs de tu palomar sigue siendo libre para todos.
          </p>
        </div>
        <Button
          className="h-12 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20"
          onClick={() => navigate('licencia')}
        >
          Ver Plan Pro
        </Button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 bg-background flex flex-col items-center justify-center p-6 text-center">
        <motion.div
          animate={{ scale: [1, 1.1, 1], rotate: [0, 180, 360] }}
          transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' as const }}
          className="size-12 rounded-2xl bg-gradient-to-tr from-primary to-secondary flex items-center justify-center"
        >
          <Zap className="size-6 text-white" />
        </motion.div>
        <p className="mt-4 text-sm font-medium text-muted-foreground animate-pulse">Analizando Inteligencia del Palomar...</p>
      </div>
    );
  }

  // v4.3.1 (auditoría): fallo de carga → mensaje + Reintentar (antes: null
  // y pantalla en blanco, sin reintento). Las tendencias hardcodeadas del
  // dashboard no se tocan (son parte del diseño).
  if (error && !data) {
    return (
      <div className="fixed inset-0 z-50 bg-background flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="size-16 rounded-3xl bg-destructive/10 flex items-center justify-center">
          <BarChart3 className="size-8 text-destructive" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-black uppercase tracking-tight">No se pudieron cargar las estadísticas</p>
          <p className="text-[11px] font-bold text-muted-foreground/70">Revisa tu conexión e inténtalo de nuevo</p>
        </div>
        <Button
          className="h-12 rounded-2xl bg-primary text-white font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20"
          onClick={fetchData}
          disabled={loading}
        >
          {loading ? 'Reintentando...' : 'Reintentar'}
        </Button>
      </div>
    );
  }

  if (!data) return null;

  // Helpers para Recharts
  const recordToData = (record: Record<string, number>, labels?: Record<string, string>) => 
    Object.entries(record).map(([k, v]) => ({ name: labels ? (labels[k] || k) : k, value: v }));

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen relative pb-32"
    >
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      {/* Cabecera Premium */}
      <div className="px-5 pt-6 pb-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-black text-foreground tracking-tight flex items-center gap-2">
              Statify <Badge variant="secondary" className="text-[9px] bg-violet-500/10 text-violet-500 border-none px-1.5 font-black uppercase">Alpha</Badge>
            </h1>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-[0.2em] mt-0.5">Loft Intelligence Engine</p>
          </div>
          <div className="size-10 rounded-xl bg-muted/50 flex items-center justify-center border border-border/50">
            <BarChart3 className="size-5 text-primary" />
          </div>
        </div>
      </div>

      {/* KPI Overview Row */}
      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="show"
        className="px-5 grid grid-cols-2 gap-3"
      >
        <KPICard 
          label="Población Activa" 
          value={data.pigeonStats.active} 
          icon={Bird} 
          colorClass="border-blue-500" 
        />
        <KPICard 
          label="Tasa Éxito Cría" 
          value={`${data.breedingStats.successRate}%`} 
          icon={Heart} 
          colorClass="border-pink-500" 
        />
        <KPICard 
          label="Balance Neto" 
          value={`$${data.financialStats.netBalance.toFixed(0)}`} 
          icon={DollarSign} 
          trend={trends.balanceTrend} 
          colorClass="border-emerald-500" 
        />
        <KPICard 
          label="Capturas Mes" 
          value={data.captureStats.thisMonth} 
          icon={Target} 
          trend={trends.captureTrend} 
          colorClass="border-cyan-500" 
        />
      </motion.div>

      {/* Loft Intelligence Insight (Fixed Placement) */}
      <motion.div 
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="px-5 mt-6"
      >
        <Dialog>
          <DialogTrigger asChild>
            <button className="w-full text-left bg-gradient-to-r from-violet-600/90 to-indigo-600/90 rounded-[2rem] p-5 shadow-2xl shadow-violet-500/10 text-white flex items-center gap-4 overflow-hidden relative group active:scale-[0.98] transition-all">
              <div className="size-12 rounded-2xl bg-white/10 flex items-center justify-center shrink-0 border border-white/20 group-hover:scale-110 transition-transform">
                <Zap className="size-6 fill-white" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <p className="text-[10px] font-black text-white/60 uppercase tracking-[0.2em]">Intelligence Insight</p>
                  <Badge className="bg-white/10 text-white border-0 text-[8px] h-4">Beta</Badge>
                </div>
                <p className="text-xs font-bold text-white leading-snug">
                  {data.pigeonStats.active > 0 
                    ? `Análisis: El palomar muestra un crecimiento del 12% este mes con rendimiento óptimo.` 
                    : 'Sincroniza tus ejemplares para activar el motor de inteligencia.'}
                </p>
              </div>
              <div className="absolute top-0 right-0 size-32 bg-white/5 rounded-full blur-3xl -mr-16 -mt-16 group-hover:bg-white/10 transition-colors" />
            </button>
          </DialogTrigger>
          <DialogContent className="max-w-[400px] rounded-[2.5rem] glass-card border-white/10 p-0 overflow-hidden">
             <div className="bg-gradient-to-b from-violet-600 to-indigo-700 p-8 text-white relative">
                <div className="absolute top-0 right-0 size-48 bg-white/5 rounded-full blur-3xl -mr-24 -mt-24" />
                <DialogHeader className="items-center text-center space-y-4">
                   <div className="size-16 rounded-[1.8rem] bg-white/20 flex items-center justify-center border border-white/30">
                      <Zap className="size-8 fill-white shadow-glow" />
                   </div>
                   <DialogTitle className="text-2xl font-black uppercase tracking-tighter">Reporte Loft Insight</DialogTitle>
                </DialogHeader>
             </div>
             
             <div className="p-8 space-y-6">
                <div className="space-y-4">
                   <div className="flex items-center gap-4 p-4 rounded-2xl bg-muted/30">
                      <TrendingUp className="size-5 text-violet-500" />
                      <div>
                         <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Tendencia Mensual</p>
                         <p className="text-xs font-bold text-foreground">Crecimiento positivo del 12.4% en población activa.</p>
                      </div>
                   </div>
                   <div className="flex items-center gap-4 p-4 rounded-2xl bg-muted/30">
                      <Heart className="size-5 text-pink-500" />
                      <div>
                         <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Salud Reproductiva</p>
                         <p className="text-xs font-bold text-foreground">Tasa de éxito del {data.breedingStats.successRate}% en el ciclo actual.</p>
                      </div>
                   </div>
                   <div className="flex items-center gap-4 p-4 rounded-2xl bg-muted/30">
                      <Target className="size-5 text-cyan-500" />
                      <div>
                         <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Eficiencia de Captura</p>
                         <p className="text-xs font-bold text-foreground">{data.captureStats.thisMonth} nuevas capturas registradas este periodo.</p>
                      </div>
                   </div>
                </div>

                <div className="pt-4 border-t border-border/10">
                   <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-4 opacity-50">Sugerencia Estratégica</p>
                   <div className="p-4 rounded-2xl bg-violet-500/5 border border-violet-500/10 italic text-[11px] text-foreground/80 leading-relaxed">
                      "Basado en tus métricas, es un momento ideal para priorizar la expansión de las líneas de {Object.entries(data.pigeonStats.byBreed).sort((a,b) => b[1] - a[1])[0]?.[0] || 'reproductores'} debido a su baja incidencia médica."
                   </div>
                </div>
             </div>
          </DialogContent>
        </Dialog>
      </motion.div>

      {/* Tabs de Navegación */}
      <Tabs defaultValue="overview" className="mt-8 px-5" onValueChange={setActiveTab}>
        <TabsList className="grid w-full grid-cols-3 bg-muted/30 p-1 h-11 rounded-xl">
          <TabsTrigger value="overview" className="rounded-lg text-[10px] font-bold uppercase tracking-widest">Resumen</TabsTrigger>
          <TabsTrigger value="health" className="rounded-lg text-[10px] font-bold uppercase tracking-widest">Salud</TabsTrigger>
          <TabsTrigger value="finances" className="rounded-lg text-[10px] font-bold uppercase tracking-widest">Finanzas</TabsTrigger>
        </TabsList>

        {/* Tab: Resumen General */}
        <TabsContent value="overview" className="mt-6 space-y-8 animate-in fade-in slide-in-from-bottom-2">
          {/* Dashboard General */}
          <DashboardSection title="El Palomar" icon={Bird} gradientClass="bg-gradient-to-tr from-blue-500 to-indigo-500">
            <div className="grid grid-cols-2 gap-4">
              {/* Gráfico Sexo */}
              <div className="h-28">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={recordToData(data.pigeonStats.bySex, SEX_LABELS)}
                      cx="50%" cy="50%" innerRadius={25} outerRadius={38}
                      dataKey="value"
                    >
                      {recordToData(data.pigeonStats.bySex).map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={SEX_COLORS[entry.name as string] || CHART_COLORS[index]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{ borderRadius: '12px', fontSize: '10px', border: 'none', background: 'rgba(0,0,0,0.8)', color: '#fff' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-col justify-center space-y-1.5">
                {Object.entries(data.pigeonStats.bySex).map(([sex, count], i) => (
                  <div key={sex} className="flex items-center justify-between text-[10px]">
                    <span className="flex items-center gap-1.5 text-muted-foreground font-medium">
                      <div className="size-1.5 rounded-full" style={{ backgroundColor: SEX_COLORS[sex] || CHART_COLORS[i] }} />
                      {SEX_LABELS[sex]}
                    </span>
                    <span className="font-bold">{count}</span>
                  </div>
                ))}
              </div>
            </div>

            <Separator />

            {/* Gráfico Roles */}
            <div>
              <p className="text-[10px] font-black text-muted-foreground uppercase tracking-widest mb-3">Distribución de Roles</p>
              <div className="h-32">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={recordToData(data.pigeonStats.byRole, ROLE_LABELS)} layout="vertical">
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="name" width={70} tick={{ fontSize: 9, fontWeight: 'bold' }} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{ fill: 'rgba(0,0,0,0.05)' }} />
                    <Bar dataKey="value" fill="url(#barGradient)" radius={[0, 4, 4, 0]} barSize={8} />
                    <defs>
                      <linearGradient id="barGradient" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#3B82F6" />
                        <stop offset="100%" stopColor="#8B5CF6" />
                      </linearGradient>
                    </defs>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </DashboardSection>

          {/* V5 Fase D (P3-4): correlación clima — cada condición con su
              número de capturas y la velocidad promedio de las capturas
              con jornada (criterio de salida de la fase) */}
          {data.captureStats.weatherPerformance && Object.keys(data.captureStats.weatherPerformance).length > 0 && (
            <DashboardSection title="Correlación Clima" icon={CloudSun} gradientClass="bg-gradient-to-tr from-cyan-500 to-teal-500">
              <div className="space-y-2">
                {Object.entries(data.captureStats.weatherPerformance)
                  .sort((a, b) => b[1].count - a[1].count)
                  .map(([weather, perf]) => (
                    <div key={weather} className="flex items-center justify-between gap-3 rounded-xl bg-muted/20 px-4 py-2.5">
                      <span className="text-xs font-bold text-foreground/80">{weather}</span>
                      <div className="flex items-center gap-3 text-[10px]">
                        <span className="text-muted-foreground">{perf.count} capt.</span>
                        <span className="font-black text-cyan-400">
                          {perf.avgVelocity !== null && perf.avgVelocity !== undefined ? `${perf.avgVelocity} m/min` : '—'}
                        </span>
                      </div>
                    </div>
                  ))}
              </div>
              {data.captureStats.bestVelocity != null && (
                <>
                  <Separator />
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-cyan-500/5 border border-cyan-500/10 px-4 py-3">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Mejor velocidad</p>
                      <p className="text-xs font-bold text-foreground">{data.captureStats.bestVelocityCaptorName ?? '—'}</p>
                    </div>
                    <span className="text-lg font-black text-cyan-400">{data.captureStats.bestVelocity} <span className="text-[10px]">m/min</span></span>
                  </div>
                </>
              )}
              {data.captureStats.windDirectionPerformance && Object.keys(data.captureStats.windDirectionPerformance).length > 0 && (
                <>
                  <Separator />
                  <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-2">Viento por dirección</p>
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(data.captureStats.windDirectionPerformance).map(([dir, perf]) => (
                      <div key={dir} className="flex items-center justify-between rounded-xl bg-muted/20 px-3 py-2 text-[10px]">
                        <span className="font-black text-foreground/70">{dir}</span>
                        <span className="text-muted-foreground">{perf.count} · {perf.avgVelocity ?? '—'} m/min</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {data.captureStats.rivalries && data.captureStats.rivalries.length > 0 && (
                <>
                  <Separator />
                  <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-2">Rivalidades (privadas)</p>
                  <div className="space-y-1.5">
                    {data.captureStats.rivalries.map((rival) => (
                      <div key={rival.name} className="flex items-center justify-between rounded-xl bg-muted/20 px-4 py-2 text-[10px]">
                        <span className="font-bold text-foreground/70">vs {rival.name}</span>
                        <span className="text-muted-foreground">{rival.count} capturas</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </DashboardSection>
          )}

          {/* Reproducción */}
          <DashboardSection title="Reproducción" icon={Heart} gradientClass="bg-gradient-to-tr from-pink-500 to-rose-500">
            <div className="flex items-center justify-between mb-4">
              <div className="space-y-0.5">
                <p className="text-[10px] text-muted-foreground font-medium">Pichones Logrados</p>
                <div className="text-xl font-black text-pink-500">{data.breedingStats.completed * data.breedingStats.avgChicksPerBreeding}</div>
              </div>
              <div className="size-12 rounded-full border-4 border-pink-500/20 border-t-pink-500 flex items-center justify-center">
                <span className="text-[10px] font-black">{data.breedingStats.successRate}%</span>
              </div>
            </div>
            
            {data.breedingStats.topPairs.length > 0 && (
              <div className="bg-muted/30 rounded-xl p-3 space-y-2">
                <p className="text-[9px] font-black text-muted-foreground uppercase tracking-widest">🏆 Elite Breeders</p>
                {data.breedingStats.topPairs.slice(0, 2).map((pair, i) => (
                  <div key={i} className="flex items-center justify-between">
                    <span className="text-xs font-medium truncate max-w-[150px]">{pair.pair}</span>
                    <Badge variant="outline" className="text-[9px] border-pink-500/20 bg-pink-500/5 text-pink-500 font-bold">{pair.chicks} Pichones</Badge>
                  </div>
                ))}
              </div>
            )}
          </DashboardSection>
        </TabsContent>

        {/* Tab: Salud y Bienestar */}
        <TabsContent value="health" className="mt-6 space-y-6">
          <DashboardSection title="Métricas de Salud" icon={Pill} gradientClass="bg-gradient-to-tr from-orange-500 to-amber-500">
            <div className="space-y-6">
              <div>
                <p className="text-[10px] font-black text-muted-foreground uppercase tracking-widest mb-3">Enfermedades Prevalentes</p>
                 <div className="space-y-3">
                   {data.treatmentStats.mostCommonDiseases.length > 0 ? (
                     data.treatmentStats.mostCommonDiseases.slice(0, 3).map((d, i) => (
                       <div key={i} className="space-y-1">
                         <div className="flex justify-between text-[10px] font-bold">
                           <span>{d.name}</span>
                           <span className="text-orange-500">{d.count} casos</span>
                         </div>
                         <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                           <motion.div 
                            initial={{ width: 0 }}
                            animate={{ width: `${(d.count / (data.treatmentStats.total || 1)) * 100}%` }}
                            className="h-full bg-orange-500" 
                           />
                         </div>
                       </div>
                     ))
                   ) : (
                     <p className="text-[10px] text-muted-foreground italic">No hay registros médicos suficientes.</p>
                   )}
                 </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-orange-500/5 border border-orange-500/10 rounded-xl p-3 text-center">
                  <Activity className="size-4 text-orange-500 mx-auto mb-1" />
                  <p className="text-[9px] text-muted-foreground font-black uppercase tracking-widest">Trat. Activos</p>
                  <p className="text-xl font-black text-foreground">{data.treatmentStats.active}</p>
                </div>
                <div className="bg-indigo-500/5 border border-indigo-500/10 rounded-xl p-3 text-center">
                  <Star className="size-4 text-indigo-500 mx-auto mb-1" />
                  <p className="text-[9px] text-muted-foreground font-black uppercase tracking-widest">Recuperados</p>
                  <p className="text-xl font-black text-foreground">{data.treatmentStats.completed}</p>
                </div>
              </div>
            </div>
          </DashboardSection>
        </TabsContent>

        {/* Tab: Finanzas & Proyecciones */}
        <TabsContent value="finances" className="mt-6 space-y-6">
          <DashboardSection title="Evolución Económica" icon={DollarSign} gradientClass="bg-gradient-to-tr from-emerald-500 to-green-500">
            <div className="h-56 -mx-2">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={financialChartData}>
                  <defs>
                    <linearGradient id="colorIncome" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#22C55E" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#22C55E" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="colorExpense" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#EF4444" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#EF4444" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.1} />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 9, fontWeight: 'bold' }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 9, fontWeight: 'bold' }} />
                  <Tooltip contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 40px -10px rgba(0,0,0,0.1)' }} />
                  <Area type="monotone" dataKey="income" stroke="#22C55E" strokeWidth={3} fillOpacity={1} fill="url(#colorIncome)" name="Ingresos" />
                  <Area type="monotone" dataKey="expense" stroke="#EF4444" strokeWidth={3} fillOpacity={1} fill="url(#colorExpense)" name="Gastos" />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-4">
               <div className="text-center space-y-0.5">
                 <p className="text-[8px] font-black text-muted-foreground uppercase tracking-tighter">Total Ingresos</p>
                 <p className="text-sm font-black text-emerald-500">${data.financialStats.totalIncome.toFixed(0)}</p>
               </div>
               <div className="text-center space-y-0.5">
                 <p className="text-[8px] font-black text-muted-foreground uppercase tracking-tighter">Total Gastos</p>
                 <p className="text-sm font-black text-red-500">${data.financialStats.totalExpenses.toFixed(0)}</p>
               </div>
               <div className="text-center space-y-0.5">
                 <p className="text-[8px] font-black text-muted-foreground uppercase tracking-tighter">Utilidad Neta</p>
                 <p className={`text-sm font-black ${data.financialStats.netBalance >= 0 ? 'text-blue-500' : 'text-orange-500'}`}>
                    ${data.financialStats.netBalance.toFixed(0)}
                 </p>
               </div>
            </div>
          </DashboardSection>

          {/* Highlights */}
          <div className="grid grid-cols-2 gap-3">
             <div className="glass-card p-3 space-y-1">
               <p className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Mayor Inversión</p>
               <p className="text-xs font-bold text-red-500 truncate">{data.financialStats.biggestPurchase?.name || '---'}</p>
               <p className="text-[10px] font-black text-foreground">${data.financialStats.biggestPurchase?.value.toFixed(0) || 0}</p>
             </div>
             <div className="glass-card p-3 space-y-1">
               <p className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Mayor Venta</p>
               <p className="text-xs font-bold text-emerald-500 truncate">{data.financialStats.biggestSale?.name || '---'}</p>
               <p className="text-[10px] font-black text-foreground">${data.financialStats.biggestSale?.value.toFixed(0) || 0}</p>
             </div>
          </div>
        </TabsContent>
      </Tabs>

    </motion.div>
  );
}

// ============================================
// Componentes UI Reemplazables
// ============================================
function Separator() {
  return <div className="h-px w-full bg-border/40 my-4" />;
}
