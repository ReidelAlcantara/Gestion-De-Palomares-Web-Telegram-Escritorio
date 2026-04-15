// ============================================
// TRATAMIENTOS SCREEN - Módulo 3 - PalomaGest
// Pantalla principal del módulo de Tratamientos Médicos.
// Muestra:
// - Cabecera con título y botón de agregar (+)
// - Búsqueda con debounce
// - Calendario mensual con indicadores de tratamientos
// - Tabs: "Activos" y "Completados"
// - Tarjetas de estadísticas
// - Tarjetas de tratamiento con datos reales de la API
// - Estado vacío cuando no hay tratamientos
// ============================================
'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion } from 'framer-motion';
import { Pill, Plus, Search, ChevronLeft, ChevronRight, Activity, CheckCircle2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/store/app-store';
import { TreatmentCard, type TreatmentCardData } from '@/components/treatment/TreatmentCard';
import { Skeleton } from '@/components/ui/skeleton';

// ============================================
// Dias de la semana en español
// ============================================
const WEEK_DAYS = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];

export function TratamientosScreen() {
  const navigate = useAppStore((s) => s.navigate);

  // --- Estado de datos ---
  const [treatments, setTreatments] = useState<TreatmentCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'active' | 'completed'>('active');

  // --- Estado del calendario ---
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [calendarTreatments, setCalendarTreatments] = useState<{
    month: string;
    year: number;
    totalDaysInMonth: number;
    treatments: { id: string; disease: string; medication: string; daysInMonth: number[]; isActive: boolean }[];
  } | null>(null);

  // ============================================
  // Cargar tratamientos
  // ============================================
  const loadTreatments = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      const res = await fetch(`/api/treatments?${params.toString()}`);
      if (res.ok) {
        const data: TreatmentCardData[] = await res.json();
        setTreatments(data);
      }
    } catch (error) {
      console.error('Error al cargar tratamientos:', error);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    loadTreatments();
  }, [loadTreatments]);

  // ============================================
  // Cargar datos del calendario
  // ============================================
  useEffect(() => {
    async function loadCalendar() {
      try {
        const res = await fetch(`/api/treatments/calendar?month=${calendarMonth}`);
        if (res.ok) {
          const data = await res.json();
          setCalendarTreatments(data);
        }
      } catch (error) {
        console.error('Error al cargar calendario:', error);
      }
    }
    loadCalendar();
  }, [calendarMonth]);

  // ============================================
  // Filtrar tratamientos según tab
  // ============================================
  const filteredTreatments = useMemo(() => {
    if (activeTab === 'active') {
      return treatments.filter((t) => t.isActive);
    }
    return treatments.filter((t) => !t.isActive);
  }, [treatments, activeTab]);

  // ============================================
  // Estadísticas
  // ============================================
  const stats = useMemo(() => {
    const activeCount = treatments.filter((t) => t.isActive).length;
    const completedCount = treatments.filter((t) => !t.isActive).length;
    const totalPigeons = treatments.reduce((sum, t) => sum + (t.isAllLoft ? 0 : t.pigeonCount), 0);
    return { activeCount, completedCount, totalPigeons };
  }, [treatments]);

  // ============================================
  // Generar grilla del calendario
  // ============================================
  const calendarGrid = useMemo(() => {
    if (!calendarTreatments) return null;

    const [yearStr, monthStr] = calendarMonth.split('-');
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10) - 1;
    const firstDay = new Date(year, month, 1);
    const totalDays = calendarTreatments.totalDaysInMonth;

    // Ajustar: 0=domingo, 1=lunes... necesitamos que la semana empiece en lunes
    let startWeekday = firstDay.getDay() - 1;
    if (startWeekday < 0) startWeekday = 6;

    // Crear mapa de días con tratamientos
    const dayMap = new Map<number, number>();
    calendarTreatments.treatments.forEach((t) => {
      t.daysInMonth.forEach((day) => {
        dayMap.set(day, (dayMap.get(day) || 0) + 1);
      });
    });

    // Generar celdas: espacios vacíos + días
    const cells: (number | null)[] = [];
    for (let i = 0; i < startWeekday; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) cells.push(d);

    return { cells, dayMap };
  }, [calendarTreatments]);

  // Nombre del mes
  const monthName = useMemo(() => {
    const [yearStr, monthStr] = calendarMonth.split('-');
    const date = new Date(parseInt(yearStr, 10), parseInt(monthStr, 10) - 1, 1);
    return date.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  }, [calendarMonth]);

  // Navegar mes anterior/siguiente
  const prevMonth = () => {
    const [yearStr, monthStr] = calendarMonth.split('-');
    const d = new Date(parseInt(yearStr, 10), parseInt(monthStr, 10) - 2, 1);
    setCalendarMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  const nextMonth = () => {
    const [yearStr, monthStr] = calendarMonth.split('-');
    const d = new Date(parseInt(yearStr, 10), parseInt(monthStr, 10), 1);
    setCalendarMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  // Día actual para resaltar
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.3 }}
      className="min-h-screen pb-6"
    >
      {/* Cabecera */}
      <div className="px-4 pt-4 pb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex items-center justify-center size-9 rounded-lg bg-orange-500/10">
            <Pill className="size-[18px] text-orange-500" />
          </div>
          <h1 className="text-xl font-bold text-foreground">Tratamientos</h1>
        </div>
        <motion.div whileTap={{ scale: 0.9 }}>
          <Button
            size="icon"
            className="rounded-lg bg-gradient-to-br from-orange-500 to-amber-500 text-white"
            onClick={() => navigate('tratamientos-add')}
          >
            <Plus className="size-5" />
          </Button>
        </motion.div>
      </div>

      {/* Búsqueda */}
      <div className="px-4 mt-2">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por enfermedad o medicamento..."
            className="pl-9 rounded-lg glass-card border-0"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Estadísticas */}
      {!loading && treatments.length > 0 && (
        <div className="px-4 mt-3 grid grid-cols-3 gap-2">
          <div className="glass-card rounded-xl p-2.5 text-center">
            <Activity className="size-4 text-green-500 mx-auto mb-1" />
            <p className="text-lg font-bold text-foreground">{stats.activeCount}</p>
            <p className="text-[10px] text-muted-foreground">Activos</p>
          </div>
          <div className="glass-card rounded-xl p-2.5 text-center">
            <CheckCircle2 className="size-4 text-emerald-500 mx-auto mb-1" />
            <p className="text-lg font-bold text-foreground">{stats.completedCount}</p>
            <p className="text-[10px] text-muted-foreground">Completados</p>
          </div>
          <div className="glass-card rounded-xl p-2.5 text-center">
            <Pill className="size-4 text-orange-500 mx-auto mb-1" />
            <p className="text-lg font-bold text-foreground">{treatments.length}</p>
            <p className="text-[10px] text-muted-foreground">Total</p>
          </div>
        </div>
      )}

      {/* Calendario mensual */}
      {!loading && treatments.length > 0 && (
        <div className="px-4 mt-4">
          <div className="glass-card rounded-xl p-3">
            {/* Navegación del mes */}
            <div className="flex items-center justify-between mb-3">
              <motion.button whileTap={{ scale: 0.9 }} onClick={prevMonth} className="size-7 flex items-center justify-center rounded-lg hover:bg-muted">
                <ChevronLeft className="size-4" />
              </motion.button>
              <span className="text-sm font-semibold capitalize">{monthName}</span>
              <motion.button whileTap={{ scale: 0.9 }} onClick={nextMonth} className="size-7 flex items-center justify-center rounded-lg hover:bg-muted">
                <ChevronRight className="size-4" />
              </motion.button>
            </div>

            {/* Encabezado de días */}
            <div className="grid grid-cols-7 gap-1 mb-1">
              {WEEK_DAYS.map((day) => (
                <div key={day} className="text-center text-[9px] font-semibold text-muted-foreground uppercase">
                  {day}
                </div>
              ))}
            </div>

            {/* Grilla del calendario */}
            {calendarGrid && (
              <div className="grid grid-cols-7 gap-1">
                {calendarGrid.cells.map((day, idx) => (
                  <div
                    key={idx}
                    className={`
                      h-7 flex items-center justify-center rounded-md text-[10px] relative
                      ${day === null ? '' : 'cursor-default'}
                      ${day === today.getDate() && todayStr === calendarMonth ? 'bg-primary/15 text-primary font-bold' : 'text-foreground'}
                    `}
                  >
                    {day !== null && (
                      <>
                        {day}
                        {/* Indicador de tratamiento */}
                        {calendarGrid.dayMap.get(day) && calendarGrid.dayMap.get(day)! > 0 && (
                          <div className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 flex gap-0.5">
                            {Array.from({ length: Math.min(calendarGrid.dayMap.get(day)!, 3) }).map((_, i) => (
                              <div key={i} className="size-1 rounded-full bg-orange-500" />
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tabs */}
      {!loading && treatments.length > 0 && (
        <div className="px-4 mt-4 flex gap-1">
          <button
            onClick={() => setActiveTab('active')}
            className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all ${
              activeTab === 'active' ? 'bg-orange-500 text-white' : 'bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            Activos ({stats.activeCount})
          </button>
          <button
            onClick={() => setActiveTab('completed')}
            className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all ${
              activeTab === 'completed' ? 'bg-orange-500 text-white' : 'bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            Completados ({stats.completedCount})
          </button>
        </div>
      )}

      {/* Contenido */}
      <div className="px-4 mt-3">
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="glass-card rounded-xl p-3">
                <div className="flex items-center gap-2">
                  <Skeleton className="size-9 rounded-lg" />
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                  <Skeleton className="h-5 w-16 rounded-md" />
                </div>
                <Skeleton className="h-1.5 w-full mt-2 rounded-full" />
              </div>
            ))}
          </div>
        ) : treatments.length === 0 && !search ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="flex flex-col items-center justify-center mt-16"
          >
            <motion.div
              animate={{ y: [0, -8, 0] }}
              transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
              className="size-20 rounded-2xl bg-gradient-to-br from-orange-500/10 to-amber-500/10 flex items-center justify-center mb-4"
            >
              <Pill className="size-10 text-orange-500/40" strokeWidth={1.5} />
            </motion.div>
            <h2 className="text-lg font-semibold text-foreground">No hay tratamientos</h2>
            <p className="text-sm text-muted-foreground text-center mt-1 max-w-[250px]">
              Registra el primer tratamiento médico para tus palomas
            </p>
            <Button
              className="mt-4 rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 text-white"
              onClick={() => navigate('tratamientos-add')}
            >
              <Plus className="size-4 mr-1" />
              Nuevo Tratamiento
            </Button>
          </motion.div>
        ) : filteredTreatments.length === 0 ? (
          <div className="flex flex-col items-center justify-center mt-12">
            <XCircle className="size-10 text-muted-foreground/30 mb-3" />
            <p className="text-sm text-muted-foreground">
              {search ? 'No se encontraron resultados' : 'No hay tratamientos en esta sección'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredTreatments.map((treatment, index) => (
              <TreatmentCard key={treatment.id} treatment={treatment} index={index} />
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}
