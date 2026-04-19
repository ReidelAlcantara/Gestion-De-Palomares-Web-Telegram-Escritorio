// ============================================
// ESTADÍSTICAS SCREEN - Módulo 7 - PalomaGest
// Pantalla principal del módulo de Estadísticas Generales.
// Muestra 5 secciones colapsables con datos reales:
//   1. Mi Palomar: totales, gráfico de sexo, roles, colores
//   2. Reproducción: activas, tasa éxito, pichones promedio
//   3. Tratamientos: activos, enfermedades y medicamentos comunes
//   4. Capturas: totales, mejores captores, por clima
//   5. Finanzas: ingresos, gastos, balance
//
// Usa Recharts para gráficos y Framer Motion para animaciones.
// ============================================
'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  BarChart3,
  Bird,
  Heart,
  Pill,
  Target,
  DollarSign,
  ChevronDown,
  Trophy,
  TrendingUp,
  Activity,
} from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  Legend,
} from 'recharts';
import { apiFetch } from '@/lib/api';

// ============================================
// Colores para gráficos de Recharts
// ============================================
const CHART_COLORS = ['#3B82F6', '#EC4899', '#22C55E', '#F59E0B', '#8B5CF6', '#06B6D4', '#EF4444', '#94A3B8', '#F97316', '#14B8A6'];
const SEX_COLORS: Record<string, string> = { MALE: '#3B82F6', FEMALE: '#EC4899', UNDEFINED: '#94A3B8' };

// ============================================
// Etiquetas legibles para campos internos
// ============================================
const SEX_LABELS: Record<string, string> = {
  MALE: 'Macho',
  FEMALE: 'Hembra',
  UNDEFINED: 'Sin Definir',
};

const ROLE_LABELS: Record<string, string> = {
  SEDUCTOR: 'Seductor(a)',
  REPRODUCTOR: 'Reproductor(a)',
  CORREDOR: 'Corredor(a)',
  CAPTURE: 'Captura',
  CHICK: 'Pichón',
  UNDEFINED: 'Sin Definir',
};

// ============================================
// Tipos de datos de la API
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
    topCaptors: { name: string; count: number }[];
    byWeather: Record<string, number>;
    byCapturedSex: Record<string, number>;
  };
  financialStats: {
    totalIncome: number;
    totalExpenses: number;
    netBalance: number;
    biggestPurchase: { value: number; name: string } | null;
    biggestSale: { value: number; name: string } | null;
  };
}

// ============================================
// Variantes de animación escalonada
// ============================================
const staggerContainer = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.1, delayChildren: 0.2 },
  },
};

const staggerItem = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { duration: 0.4 } },
};

// ============================================
// Función auxiliar para convertir record a array de chart
// ============================================
function recordToChartData(record: Record<string, number>, labelMap?: Record<string, string>) {
  return Object.entries(record).map(([key, value]) => ({
    name: labelMap ? (labelMap[key] || key) : key,
    value,
  }));
}

// ============================================
// Componente de medallas para ranking
// ============================================
function getMedal(rank: number) {
  if (rank === 0) return '🥇';
  if (rank === 1) return '🥈';
  if (rank === 2) return '🥉';
  return `#${rank + 1}`;
}

// ============================================
// Componente EstadisticasScreen
// ============================================
export function EstadisticasScreen() {
  const [data, setData] = useState<StatisticsData | null>(null);
  const [loading, setLoading] = useState(true);
  // Estado de cada sección colapsable (true = abierto)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    palomar: true,
    reproduccion: false,
    tratamientos: false,
    capturas: false,
    finanzas: false,
  });

  // Cargar datos de la API
  useEffect(() => {
    async function fetchData() {
      try {
        const res = await apiFetch('/api/statistics');
        if (res.ok) {
          const json = await res.json();
          setData(json);
        }
      } catch (err) {
        console.error('Error al cargar estadísticas:', err);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, []);

  // Toggle de sección colapsable
  const toggleSection = (key: string) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Datos de ejemplo mensuales para gráfico de tendencia financiera
  const mockMonthlyData = [
    { name: 'Ene', ingresos: 500, gastos: 300 },
    { name: 'Feb', ingresos: 800, gastos: 400 },
    { name: 'Mar', ingresos: 600, gastos: 500 },
    { name: 'Abr', ingresos: 900, gastos: 350 },
    { name: 'May', ingresos: 700, gastos: 600 },
    { name: 'Jun', ingresos: 1100, gastos: 450 },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.3 }}
      className="min-h-screen pb-6"
    >
      {/* Cabecera del módulo */}
      <div className="px-4 pt-4 pb-2 flex items-center gap-2">
        <div className="flex items-center justify-center size-9 rounded-lg bg-indigo-500/10">
          <BarChart3 className="size-[18px] text-indigo-500" />
        </div>
        <h1 className="text-xl font-bold text-foreground">Estadísticas Generales</h1>
      </div>

      {/* Estado de carga */}
      {loading && (
        <div className="px-4 mt-6 flex flex-col items-center gap-3">
          <div className="size-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
          <p className="text-sm text-muted-foreground">Cargando estadísticas...</p>
        </div>
      )}

      {/* Contenido principal */}
      {data && !loading && (
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          animate="show"
          className="px-4 mt-3 space-y-3"
        >
          {/* ============================================ */}
          {/* SECCIÓN 1: MI PALOMAR */}
          {/* ============================================ */}
          <motion.div variants={staggerItem}>
            <Collapsible
              open={openSections.palomar}
              onOpenChange={() => toggleSection('palomar')}
            >
              <CollapsibleTrigger className="w-full">
                <div className="glass-card p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center justify-center size-8 rounded-lg bg-blue-500/10">
                        <Bird className="size-4 text-blue-500" />
                      </div>
                      <div className="text-left">
                        <h2 className="text-sm font-semibold text-foreground">📊 Mi Palomar</h2>
                        <p className="text-[10px] text-muted-foreground">{data.pigeonStats.total} palomas registradas</p>
                      </div>
                    </div>
                    <ChevronDown className={`size-4 text-muted-foreground transition-transform ${openSections.palomar ? 'rotate-180' : ''}`} />
                  </div>

                  {/* Tarjetas resumen */}
                  <div className="grid grid-cols-3 gap-2 mt-3">
                    <div className="bg-blue-50 dark:bg-blue-950/30 rounded-lg p-2 text-center">
                      <p className="text-lg font-bold text-blue-500">{data.pigeonStats.total}</p>
                      <p className="text-[10px] text-muted-foreground">Total</p>
                    </div>
                    <div className="bg-green-50 dark:bg-green-950/30 rounded-lg p-2 text-center">
                      <p className="text-lg font-bold text-green-500">{data.pigeonStats.active}</p>
                      <p className="text-[10px] text-muted-foreground">Activas</p>
                    </div>
                    <div className="bg-red-50 dark:bg-red-950/30 rounded-lg p-2 text-center">
                      <p className="text-lg font-bold text-red-500">{data.pigeonStats.inactive}</p>
                      <p className="text-[10px] text-muted-foreground">Inactivas</p>
                    </div>
                  </div>
                </div>
              </CollapsibleTrigger>

              <CollapsibleContent>
                <div className="glass-card p-4 mt-1 rounded-t-none space-y-4">
                  {/* Gráfico de distribución por sexo (Pie) */}
                  {Object.keys(data.pigeonStats.bySex).length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-2">Distribución por Sexo</p>
                      <div className="h-[180px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={recordToChartData(data.pigeonStats.bySex, SEX_LABELS)}
                              cx="50%"
                              cy="50%"
                              innerRadius={40}
                              outerRadius={70}
                              dataKey="value"
                              label={({ name, value }) => `${name}: ${value}`}
                              labelLine={false}
                            >
                              {recordToChartData(data.pigeonStats.bySex).map((_, i) => (
                                <Cell key={i} fill={SEX_COLORS[Object.keys(data.pigeonStats.bySex)[i]] || CHART_COLORS[i]} />
                              ))}
                            </Pie>
                            <Tooltip />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}

                  {/* Gráfico de distribución por rol (Bar) */}
                  {Object.keys(data.pigeonStats.byRole).length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-2">Distribución por Rol</p>
                      <div className="h-[160px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={recordToChartData(data.pigeonStats.byRole, ROLE_LABELS)} layout="vertical">
                            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                            <XAxis type="number" />
                            <YAxis type="category" dataKey="name" width={80} tick={{ fontSize: 10 }} />
                            <Tooltip />
                            <Bar dataKey="value" fill="#8B5CF6" radius={[0, 4, 4, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}

                  {/* Distribución por color */}
                  {Object.keys(data.pigeonStats.byColor).length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-2">Distribución por Color</p>
                      <div className="h-[160px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={recordToChartData(data.pigeonStats.byColor)} layout="vertical">
                            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                            <XAxis type="number" />
                            <YAxis type="category" dataKey="name" width={80} tick={{ fontSize: 10 }} />
                            <Tooltip />
                            <Bar dataKey="value" fill="#3B82F6" radius={[0, 4, 4, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}

                  {/* Mensaje si no hay datos */}
                  {data.pigeonStats.total === 0 && (
                    <p className="text-xs text-muted-foreground text-center py-4">No hay palomas registradas aún</p>
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          </motion.div>

          {/* ============================================ */}
          {/* SECCIÓN 2: REPRODUCCIÓN */}
          {/* ============================================ */}
          <motion.div variants={staggerItem}>
            <Collapsible
              open={openSections.reproduccion}
              onOpenChange={() => toggleSection('reproduccion')}
            >
              <CollapsibleTrigger className="w-full">
                <div className="glass-card p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center justify-center size-8 rounded-lg bg-pink-500/10">
                        <Heart className="size-4 text-pink-500" />
                      </div>
                      <div className="text-left">
                        <h2 className="text-sm font-semibold text-foreground">🐣 Reproducción</h2>
                        <p className="text-[10px] text-muted-foreground">{data.breedingStats.active} activas</p>
                      </div>
                    </div>
                    <ChevronDown className={`size-4 text-muted-foreground transition-transform ${openSections.reproduccion ? 'rotate-180' : ''}`} />
                  </div>

                  <div className="grid grid-cols-3 gap-2 mt-3">
                    <div className="bg-pink-50 dark:bg-pink-950/30 rounded-lg p-2 text-center">
                      <p className="text-lg font-bold text-pink-500">{data.breedingStats.active}</p>
                      <p className="text-[10px] text-muted-foreground">Activas</p>
                    </div>
                    <div className="bg-green-50 dark:bg-green-950/30 rounded-lg p-2 text-center">
                      <p className="text-lg font-bold text-green-500">{data.breedingStats.successRate}%</p>
                      <p className="text-[10px] text-muted-foreground">Éxito</p>
                    </div>
                    <div className="bg-violet-50 dark:bg-violet-950/30 rounded-lg p-2 text-center">
                      <p className="text-lg font-bold text-violet-500">{data.breedingStats.avgChicksPerBreeding}</p>
                      <p className="text-[10px] text-muted-foreground">Prom. Pichones</p>
                    </div>
                  </div>
                </div>
              </CollapsibleTrigger>

              <CollapsibleContent>
                <div className="glass-card p-4 mt-1 rounded-t-none space-y-4">
                  {/* Parejas más productivas */}
                  {data.breedingStats.topPairs.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-2">🏆 Parejas Más Productivas</p>
                      <div className="space-y-1.5">
                        {data.breedingStats.topPairs.map((pair, i) => (
                          <div key={i} className="flex items-center gap-2 text-sm">
                            <span className="text-sm">{getMedal(i)}</span>
                            <span className="flex-1 text-foreground truncate">{pair.pair}</span>
                            <span className="text-pink-500 font-semibold">{pair.chicks} pichones</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Estadísticas adicionales */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-muted/50 rounded-lg p-2 text-center">
                      <p className="text-base font-bold text-foreground">{data.breedingStats.completed}</p>
                      <p className="text-[10px] text-muted-foreground">Completadas</p>
                    </div>
                    <div className="bg-muted/50 rounded-lg p-2 text-center">
                      <p className="text-base font-bold text-foreground">{data.breedingStats.failed}</p>
                      <p className="text-[10px] text-muted-foreground">Fallidas</p>
                    </div>
                  </div>

                  {data.breedingStats.total === 0 && (
                    <p className="text-xs text-muted-foreground text-center py-4">No hay reproducciones registradas aún</p>
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          </motion.div>

          {/* ============================================ */}
          {/* SECCIÓN 3: TRATAMIENTOS */}
          {/* ============================================ */}
          <motion.div variants={staggerItem}>
            <Collapsible
              open={openSections.tratamientos}
              onOpenChange={() => toggleSection('tratamientos')}
            >
              <CollapsibleTrigger className="w-full">
                <div className="glass-card p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center justify-center size-8 rounded-lg bg-orange-500/10">
                        <Pill className="size-4 text-orange-500" />
                      </div>
                      <div className="text-left">
                        <h2 className="text-sm font-semibold text-foreground">💊 Tratamientos</h2>
                        <p className="text-[10px] text-muted-foreground">{data.treatmentStats.active} activos</p>
                      </div>
                    </div>
                    <ChevronDown className={`size-4 text-muted-foreground transition-transform ${openSections.tratamientos ? 'rotate-180' : ''}`} />
                  </div>

                  <div className="grid grid-cols-3 gap-2 mt-3">
                    <div className="bg-orange-50 dark:bg-orange-950/30 rounded-lg p-2 text-center">
                      <p className="text-lg font-bold text-orange-500">{data.treatmentStats.active}</p>
                      <p className="text-[10px] text-muted-foreground">Activos</p>
                    </div>
                    <div className="bg-green-50 dark:bg-green-950/30 rounded-lg p-2 text-center">
                      <p className="text-lg font-bold text-green-500">{data.treatmentStats.completed}</p>
                      <p className="text-[10px] text-muted-foreground">Completados</p>
                    </div>
                    <div className="bg-blue-50 dark:bg-blue-950/30 rounded-lg p-2 text-center">
                      <p className="text-lg font-bold text-blue-500">{data.treatmentStats.total}</p>
                      <p className="text-[10px] text-muted-foreground">Total</p>
                    </div>
                  </div>
                </div>
              </CollapsibleTrigger>

              <CollapsibleContent>
                <div className="glass-card p-4 mt-1 rounded-t-none space-y-4">
                  {/* Enfermedades más comunes */}
                  {data.treatmentStats.mostCommonDiseases.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-2">Enfermedades Más Comunes</p>
                      <div className="h-[160px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={data.treatmentStats.mostCommonDiseases} layout="vertical">
                            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                            <XAxis type="number" />
                            <YAxis type="category" dataKey="name" width={160} tick={{ fontSize: 9 }} />
                            <Tooltip />
                            <Bar dataKey="count" fill="#F97316" radius={[0, 4, 4, 0]} name="Veces" />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}

                  {/* Medicamentos más usados */}
                  {data.treatmentStats.mostUsedMedications.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-2">Medicamentos Más Usados</p>
                      <div className="h-[160px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={data.treatmentStats.mostUsedMedications} layout="vertical">
                            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                            <XAxis type="number" />
                            <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 9 }} />
                            <Tooltip />
                            <Bar dataKey="count" fill="#3B82F6" radius={[0, 4, 4, 0]} name="Veces" />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}

                  {data.treatmentStats.total === 0 && (
                    <p className="text-xs text-muted-foreground text-center py-4">No hay tratamientos registrados aún</p>
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          </motion.div>

          {/* ============================================ */}
          {/* SECCIÓN 4: CAPTURAS */}
          {/* ============================================ */}
          <motion.div variants={staggerItem}>
            <Collapsible
              open={openSections.capturas}
              onOpenChange={() => toggleSection('capturas')}
            >
              <CollapsibleTrigger className="w-full">
                <div className="glass-card p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center justify-center size-8 rounded-lg bg-cyan-500/10">
                        <Target className="size-4 text-cyan-500" />
                      </div>
                      <div className="text-left">
                        <h2 className="text-sm font-semibold text-foreground">🎯 Capturas</h2>
                        <p className="text-[10px] text-muted-foreground">{data.captureStats.thisMonth} este mes</p>
                      </div>
                    </div>
                    <ChevronDown className={`size-4 text-muted-foreground transition-transform ${openSections.capturas ? 'rotate-180' : ''}`} />
                  </div>

                  <div className="grid grid-cols-2 gap-2 mt-3">
                    <div className="bg-cyan-50 dark:bg-cyan-950/30 rounded-lg p-2 text-center">
                      <p className="text-lg font-bold text-cyan-500">{data.captureStats.total}</p>
                      <p className="text-[10px] text-muted-foreground">Total</p>
                    </div>
                    <div className="bg-teal-50 dark:bg-teal-950/30 rounded-lg p-2 text-center">
                      <p className="text-lg font-bold text-teal-500">{data.captureStats.thisMonth}</p>
                      <p className="text-[10px] text-muted-foreground">Este Mes</p>
                    </div>
                  </div>
                </div>
              </CollapsibleTrigger>

              <CollapsibleContent>
                <div className="glass-card p-4 mt-1 rounded-t-none space-y-4">
                  {/* Top captores (leaderboard) */}
                  {data.captureStats.topCaptors.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1">
                        <Trophy className="size-3" /> Mejores Cautores
                      </p>
                      <div className="space-y-1.5">
                        {data.captureStats.topCaptors.map((captor, i) => (
                          <div key={i} className="flex items-center gap-2 text-sm">
                            <span className="text-sm">{getMedal(i)}</span>
                            <span className="flex-1 text-foreground truncate">{captor.name}</span>
                            <span className="text-cyan-500 font-semibold">{captor.count} capturas</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Por clima */}
                  {Object.keys(data.captureStats.byWeather).length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-2">Por Condiciones Climáticas</p>
                      <div className="h-[140px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={recordToChartData(data.captureStats.byWeather)} layout="vertical">
                            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                            <XAxis type="number" />
                            <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 10 }} />
                            <Tooltip />
                            <Bar dataKey="value" fill="#06B6D4" radius={[0, 4, 4, 0]} name="Capturas" />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}

                  {/* Por sexo de capturada */}
                  {Object.keys(data.captureStats.byCapturedSex).length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-2">Sexo de Capturadas</p>
                      <div className="h-[160px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={recordToChartData(data.captureStats.byCapturedSex, SEX_LABELS)}
                              cx="50%"
                              cy="50%"
                              innerRadius={35}
                              outerRadius={60}
                              dataKey="value"
                              label={({ name, value }) => `${name}: ${value}`}
                              labelLine={false}
                            >
                              {recordToChartData(data.captureStats.byCapturedSex).map((_, i) => (
                                <Cell key={i} fill={SEX_COLORS[Object.keys(data.captureStats.byCapturedSex)[i]] || CHART_COLORS[i]} />
                              ))}
                            </Pie>
                            <Tooltip />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}

                  {data.captureStats.total === 0 && (
                    <p className="text-xs text-muted-foreground text-center py-4">No hay capturas registradas aún</p>
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          </motion.div>

          {/* ============================================ */}
          {/* SECCIÓN 5: FINANZAS */}
          {/* ============================================ */}
          <motion.div variants={staggerItem}>
            <Collapsible
              open={openSections.finanzas}
              onOpenChange={() => toggleSection('finanzas')}
            >
              <CollapsibleTrigger className="w-full">
                <div className="glass-card p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center justify-center size-8 rounded-lg bg-emerald-500/10">
                        <DollarSign className="size-4 text-emerald-500" />
                      </div>
                      <div className="text-left">
                        <h2 className="text-sm font-semibold text-foreground">💰 Finanzas</h2>
                        <p className="text-[10px] text-muted-foreground">
                          Balance: ${data.financialStats.netBalance.toFixed(2)}
                        </p>
                      </div>
                    </div>
                    <ChevronDown className={`size-4 text-muted-foreground transition-transform ${openSections.finanzas ? 'rotate-180' : ''}`} />
                  </div>

                  <div className="grid grid-cols-3 gap-2 mt-3">
                    <div className="bg-green-50 dark:bg-green-950/30 rounded-lg p-2 text-center">
                      <p className="text-base font-bold text-green-500">${data.financialStats.totalIncome.toFixed(0)}</p>
                      <p className="text-[10px] text-muted-foreground">Ingresos</p>
                    </div>
                    <div className="bg-red-50 dark:bg-red-950/30 rounded-lg p-2 text-center">
                      <p className="text-base font-bold text-red-500">${data.financialStats.totalExpenses.toFixed(0)}</p>
                      <p className="text-[10px] text-muted-foreground">Gastos</p>
                    </div>
                    <div className={`rounded-lg p-2 text-center ${data.financialStats.netBalance >= 0 ? 'bg-emerald-50 dark:bg-emerald-950/30' : 'bg-red-50 dark:bg-red-950/30'}`}>
                      <p className={`text-base font-bold ${data.financialStats.netBalance >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                        ${data.financialStats.netBalance.toFixed(0)}
                      </p>
                      <p className="text-[10px] text-muted-foreground">Balance</p>
                    </div>
                  </div>
                </div>
              </CollapsibleTrigger>

              <CollapsibleContent>
                <div className="glass-card p-4 mt-1 rounded-t-none space-y-4">
                  {/* Gráfico de tendencia mensual (datos de ejemplo) */}
                  <div>
                    <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1">
                      <TrendingUp className="size-3" /> Tendencia Mensual (ejemplo)
                    </p>
                    <div className="h-[180px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={mockMonthlyData}>
                          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                          <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                          <YAxis tick={{ fontSize: 10 }} />
                          <Tooltip />
                          <Legend iconType="circle" wrapperStyle={{ fontSize: 10 }} />
                          <Line type="monotone" dataKey="ingresos" stroke="#22C55E" strokeWidth={2} dot={{ r: 3 }} name="Ingresos" />
                          <Line type="monotone" dataKey="gastos" stroke="#EF4444" strokeWidth={2} dot={{ r: 3 }} name="Gastos" />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Mayor compra y venta */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-muted/50 rounded-lg p-2.5">
                      <p className="text-[10px] text-muted-foreground">Mayor Compra</p>
                      {data.financialStats.biggestPurchase ? (
                        <>
                          <p className="text-sm font-semibold text-red-500">${data.financialStats.biggestPurchase.value.toFixed(2)}</p>
                          <p className="text-[10px] text-foreground truncate">{data.financialStats.biggestPurchase.name}</p>
                        </>
                      ) : (
                        <p className="text-xs text-muted-foreground">Sin datos</p>
                      )}
                    </div>
                    <div className="bg-muted/50 rounded-lg p-2.5">
                      <p className="text-[10px] text-muted-foreground">Mayor Venta</p>
                      {data.financialStats.biggestSale ? (
                        <>
                          <p className="text-sm font-semibold text-green-500">${data.financialStats.biggestSale.value.toFixed(2)}</p>
                          <p className="text-[10px] text-foreground truncate">{data.financialStats.biggestSale.name}</p>
                        </>
                      ) : (
                        <p className="text-xs text-muted-foreground">Sin datos</p>
                      )}
                    </div>
                  </div>
                </div>
              </CollapsibleContent>
            </Collapsible>
          </motion.div>
        </motion.div>
      )}
    </motion.div>
  );
}
