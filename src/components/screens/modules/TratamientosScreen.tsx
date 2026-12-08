// ============================================
// TRATAMIENTOS SCREEN - Módulo 3 - PalomaGest
// Pantalla principal con diseño "Statify Experience".
// Gestión sanitaria con calendario inteligente.
// ============================================
'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Pill, Plus, Search, ChevronLeft, ChevronRight, Activity, CheckCircle2, XCircle, LayoutGrid, Zap, History, Calendar, AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useAppStore } from '@/store/app-store';
import { TreatmentCard, type TreatmentCardData } from '@/components/treatment/TreatmentCard';
// V5 Fase C (P2-1/P2-3): pestañas de Salud 2.0 — calendario preventivo
// y botiquín con consumo derivado.
import { ProtocolsSection } from '@/components/treatment/ProtocolsSection';
import { StockSection } from '@/components/treatment/StockSection';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { fetchAllPages } from '@/lib/list-pages';
import { getCachedRows, cacheRows } from '@/lib/sync/engine';
import { toTreatmentData, pigeonsByIdMap, buildTreatmentCalendar } from '@/lib/sync/adapters';

const WEEK_DAYS = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];

// ============================================
// Variantes de Animación
// ============================================
const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.05, delayChildren: 0.1 },
  },
};

export function TratamientosScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const [treatments, setTreatments] = useState<TreatmentCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Calendario
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [calendarTreatments, setCalendarTreatments] = useState<any>(null);
  // v4.3.12 (P2-05 del informe): el calendario ya no calla sus fallos.
  // Antes, si fallaba la carga de un mes (red caída o res no-ok), el
  // catch volvía al espejo y la UI seguía mostrando los datos del mes
  // anterior sin ningún aviso — datos obsoletos presentados como actuales.
  const [calendarError, setCalendarError] = useState(false);
  const [calendarRetry, setCalendarRetry] = useState(0);

  // Cargar datos (sync offline v3.9.0: cache-first + espejo en cada lectura)
  const loadTreatments = useCallback(async () => {
    // 1. Espejo local al instante (offline incluido)
    try {
      const [treatmentRows, pigeonRows] = await Promise.all([
        getCachedRows('treatments'),
        getCachedRows('pigeons'),
      ]);
      if (treatmentRows.length > 0) {
        const byId = pigeonsByIdMap(pigeonRows);
        setTreatments(treatmentRows.map((t) => toTreatmentData(t, byId)));
      }
    } catch { /* espejo no disponible */ }

    // 2. Refresco online
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      // Fase 3 (PG-21): conjunto completo por páginas acotadas (cursor)
      const rows: TreatmentCardData[] = await fetchAllPages<TreatmentCardData>(
        `/api/treatments?${params.toString()}`,
      );
      setTreatments(rows);
      void cacheRows('treatments', rows);
    } catch (error) {
      // Sin red: el espejo local (si se cargó arriba) queda en pantalla
      console.error(error);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    // Microtask: difiere el setLoading(true) síncrono fuera del effect.
    // v4.2.0 (auditoría M-8): debounce de 350 ms — antes un GET por
    // tecla en el buscador (y respuestas fuera de orden podían pintar
    // resultados del query anterior).
    const t = setTimeout(() => {
      queueMicrotask(() => {
        void loadTreatments();
      });
    }, 350);
    return () => clearTimeout(t);
  }, [loadTreatments]);

  useEffect(() => {
    async function loadCalendar() {
      // Fase C2 — cache-first: derivar el calendario del espejo local
      // (cálculo puro, misma lógica que la ruta REST). Sin red el calendario
      // ya está en pantalla al instante.
      async function fromMirror() {
        try {
          const rows = await getCachedRows('treatments');
          if (rows.length > 0) {
            setCalendarTreatments(buildTreatmentCalendar(rows, calendarMonth));
          }
        } catch { /* espejo no disponible */ }
      }
      await fromMirror();

      // Refresco online (reemplaza la vista local si hay red)
      try {
        const res = await apiFetch(`/api/treatments/calendar?month=${calendarMonth}`);
        if (res.ok) {
          setCalendarTreatments(await res.json());
          setCalendarError(false);
        } else {
          // v4.3.12 (P2-05): respuesta de error del servidor → estado de
          // error (el espejo, si existe, queda como respaldo etiquetado)
          setCalendarError(true);
        }
      } catch {
        // Sin red: releer el espejo (el pull de arranque pudo terminar
        // mientras tanto) y quedarlo como vista definitiva.
        // v4.3.12 (P2-05): el fallo SIEMPRE se avisa — con espejo los
        // datos quedan en pantalla pero etiquetados como sin actualizar
        // (el espejo puede estar obsoleto); sin espejo, error pleno.
        await fromMirror();
        setCalendarError(true);
      }
    }
    loadCalendar();
    // v4.3.12 (P2-05): reintento manual del usuario — el botón dispara
    // una nueva carga del mes (calendarRetry en deps)
  }, [calendarMonth, calendarRetry]);

  // KPIs
  const stats = useMemo(() => {
    const active = treatments.filter(t => t.isActive).length;
    // v4.3.3 (P2-03 del informe): "Éxito" solo cuenta tratamientos
    // TERMINADOS (endDate ya pasó). Antes contaba todo lo no activo —
    // incluidos los programados para el futuro, que aún no pueden
    // haber tenido éxito.
    const now = Date.now();
    const completed = treatments.filter(
      t => !t.isActive && t.endDate && new Date(t.endDate).getTime() < now
    ).length;
    return { active, completed, total: treatments.length };
  }, [treatments]);

  // Búsqueda local (offline: el filtro del servidor no está disponible)
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return treatments;
    return treatments.filter(
      (t) => t.disease.toLowerCase().includes(q) || t.medication.toLowerCase().includes(q)
    );
  }, [treatments, search]);

  // Calendario Grid
  const calendarGrid = useMemo(() => {
    if (!calendarTreatments) return null;
    const [yearStr, monthStr] = calendarMonth.split('-');
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10) - 1;
    const firstDay = new Date(year, month, 1);
    let startWeekday = firstDay.getDay() - 1;
    if (startWeekday < 0) startWeekday = 6;
    const dayMap = new Map<number, number>();
    calendarTreatments.treatments.forEach((t: any) => {
      t.daysInMonth.forEach((day: number) => {
        dayMap.set(day, (dayMap.get(day) || 0) + 1);
      });
    });
    const cells: (number | null)[] = [];
    for (let i = 0; i < startWeekday; i++) cells.push(null);
    for (let d = 1; d <= calendarTreatments.totalDaysInMonth; d++) cells.push(d);
    return { cells, dayMap };
  }, [calendarTreatments, calendarMonth]);

  const monthName = useMemo(() => {
    const [yearStr, monthStr] = calendarMonth.split('-');
    const date = new Date(parseInt(yearStr, 10), parseInt(monthStr, 10) - 1, 1);
    return date.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  }, [calendarMonth]);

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

  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen relative pb-32"
    >
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      {/* Cabecera Statify */}
      <div className="px-5 pt-8 pb-4">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <h1 className="text-2xl font-black text-foreground tracking-tighter flex items-center gap-2 uppercase">
              Sanidad <Badge variant="secondary" className="bg-orange-500/10 text-orange-500 border-none text-[8px] font-black px-1.5 py-0">MÓDULO 3</Badge>
            </h1>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-[0.2em]">Tratamientos y Prevención</p>
          </div>
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate('tratamientos-add')}
            className="size-11 rounded-2xl bg-gradient-to-br from-orange-600 to-amber-600 text-white shadow-lg flex items-center justify-center p-0.5"
          >
             <Plus className="size-6" />
          </motion.button>
        </div>
      </div>

      {/* KPI Dashboard - Health */}
      <div className="px-5 sm:px-8 lg:px-12 mb-6 grid grid-cols-3 gap-3">
         <div className="flex flex-col items-center justify-center p-3 glass-card text-center">
            <Activity className="size-3.5 text-orange-500 mb-1" />
            <span className="text-lg font-black text-foreground">{stats.active}</span>
            <span className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Activos</span>
         </div>
         <div className="flex flex-col items-center justify-center p-3 glass-card text-center">
            <CheckCircle2 className="size-3.5 text-success mb-1" />
            <span className="text-lg font-black text-foreground">{stats.completed}</span>
            <span className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Éxito</span>
         </div>
         <div className="flex flex-col items-center justify-center p-3 glass-card text-center">
            <Pill className="size-3.5 text-primary mb-1" />
            <span className="text-lg font-black text-foreground">{stats.total}</span>
            <span className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Historial</span>
         </div>
      </div>

      <div className="px-5 space-y-6">
        {/* Calendario de Tratamientos Premium */}
        {!loading && treatments.length > 0 && (
          <div className="glass-card rounded-2xl p-4 space-y-4">
             <div className="flex items-center justify-between border-b border-border/10 pb-3">
                <div className="flex items-center gap-2">
                   <Calendar className="size-3.5 text-orange-500" />
                   <span className="text-[10px] font-black uppercase tracking-widest leading-none mt-0.5">{monthName}</span>
                </div>
                <div className="flex items-center gap-1">
                   <Button variant="ghost" size="icon" className="size-7 rounded-lg" onClick={prevMonth}><ChevronLeft className="size-4" /></Button>
                   <Button variant="ghost" size="icon" className="size-7 rounded-lg" onClick={nextMonth}><ChevronRight className="size-4" /></Button>
                </div>
             </div>

             <div className="grid grid-cols-7 gap-1">
                {WEEK_DAYS.map(d => <div key={d} className="text-center text-[8px] font-black text-muted-foreground uppercase pb-1">{d}</div>)}
                {calendarGrid?.cells.map((day, i) => (
                  <div key={i} className={`h-8 flex flex-col items-center justify-center rounded-lg text-[10px] font-bold relative ${
                    day === today.getDate() && todayStr === calendarMonth ? 'bg-orange-500/10 text-orange-500' : 'text-foreground/70'
                  }`}>
                    {day}
                    {calendarGrid.dayMap.get(day || 0) && (
                      <div className="absolute bottom-1 flex gap-0.5">
                        {Array.from({ length: Math.min(calendarGrid.dayMap.get(day || 0) || 0, 3) }).map((_, j) => (
                          <div key={j} className="size-1 rounded-full bg-orange-500" />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
             </div>

             {/* v4.3.12 (P2-05): fallo de carga del mes → aviso honesto y
                 reintento. El aviso vive DENTRO de la tarjeta del calendario
                 (compacto) para no desplazar el resto de la pantalla. */}
             {calendarError && (
               <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/20 bg-destructive/5 px-3 py-2.5">
                 <div className="flex items-center gap-2 min-w-0">
                   <AlertTriangle className="size-3.5 text-destructive shrink-0" />
                   <span className="text-[9px] font-bold text-destructive/90 uppercase tracking-widest truncate">
                     {calendarTreatments
                       ? 'Calendario sin actualizar (mes anterior)'
                       : 'No se pudo cargar el calendario del mes'}
                   </span>
                 </div>
                 <Button
                   variant="outline"
                   size="sm"
                   className="h-7 rounded-lg px-2.5 text-[9px] font-black uppercase tracking-widest shrink-0 border-destructive/20 bg-transparent hover:bg-destructive/10"
                   onClick={() => setCalendarRetry((n) => n + 1)}
                   disabled={loading}
                 >
                   <RefreshCw className="size-3 mr-1" /> Reintentar
                 </Button>
               </div>
             )}
          </div>
        )}

        {/* Tabs Moderna — V5 Fase C: 4 pestañas (curso, prevención,
            botiquín, historial) para cubrir el pilar P2 completo */}
        <Tabs defaultValue="active" className="space-y-6">
          <TabsList className="w-full h-12 bg-muted/30 p-1.5 rounded-2xl border border-border/10 backdrop-blur-sm grid grid-cols-4 gap-1">
            <TabsTrigger 
              value="active" 
              className="rounded-xl text-[9px] font-black uppercase tracking-widest px-1 data-[state=active]:bg-background data-[state=active]:text-orange-500 data-[state=active]:shadow-sm"
            >
              En Curso
            </TabsTrigger>
            <TabsTrigger 
              value="prevencion" 
              className="rounded-xl text-[9px] font-black uppercase tracking-widest px-1 data-[state=active]:bg-background data-[state=active]:text-orange-500 data-[state=active]:shadow-sm"
            >
              Prevención
            </TabsTrigger>
            <TabsTrigger 
              value="stock" 
              className="rounded-xl text-[9px] font-black uppercase tracking-widest px-1 data-[state=active]:bg-background data-[state=active]:text-orange-500 data-[state=active]:shadow-sm"
            >
              Stock
            </TabsTrigger>
            <TabsTrigger 
              value="history" 
              className="rounded-xl text-[9px] font-black uppercase tracking-widest px-1 data-[state=active]:bg-background data-[state=active]:text-muted-foreground data-[state=active]:shadow-sm"
            >
              Historial
            </TabsTrigger>
          </TabsList>

          <div className="space-y-4">
             <div className="relative group">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-orange-500 transition-colors" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar enfermedad o medicina..."
                  className="pl-11 h-12 rounded-2xl glass-card border-none text-sm font-medium"
                />
             </div>

             <TabsContent value="active" className="mt-0">
               <AnimatePresence mode="wait">
                  {loading ? (
                    <div className="space-y-3">
                       {[1,2,3].map(i => <Skeleton key={i} className="h-28 w-full rounded-2xl" />)}
                    </div>
                  ) : filtered.filter(t => t.isActive).length === 0 ? (
                    <EmptyState text="Sin tratamientos activos" icon={Zap} />
                  ) : (
                    <motion.div variants={containerVariants} initial="hidden" animate="show" className="responsive-grid">
                       {filtered.filter(t => t.isActive).map((t, i) => <TreatmentCard key={t.id} treatment={t} index={i} />)}
                    </motion.div>
                  )}
               </AnimatePresence>
             </TabsContent>

             <TabsContent value="history" className="mt-0 opacity-80">
               <AnimatePresence mode="wait">
                  {loading ? (
                     <div className="space-y-3">
                        {[1,2,3].map(i => <Skeleton key={i} className="h-28 w-full rounded-2xl" />)}
                     </div>
                  ) : filtered.filter(t => !t.isActive).length === 0 ? (
                     <EmptyState text="Sin historial" icon={History} />
                  ) : (
                    <motion.div variants={containerVariants} initial="hidden" animate="show" className="responsive-grid">
                       {filtered.filter(t => !t.isActive).map((t, i) => <TreatmentCard key={t.id} treatment={t} index={i} />)}
                    </motion.div>
                  )}
               </AnimatePresence>
             </TabsContent>

             {/* V5 Fase C (P2-1): calendario sanitario preventivo — planes
                 recurrentes con recordatorio por bot; función online. */}
             <TabsContent value="prevencion" className="mt-0">
               <ProtocolsSection />
             </TabsContent>

             {/* V5 Fase C (P2-3): botiquín con vencimientos y consumo
                 derivado de los tratamientos; función Pro. */}
             <TabsContent value="stock" className="mt-0">
               <StockSection />
             </TabsContent>
          </div>
        </Tabs>
      </div>

      {/* FAB Smart */}
      <AnimatePresence>
        {treatments.length > 5 && (
          <motion.button
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate('tratamientos-add')}
            className="fixed bottom-24 right-5 z-40 size-14 rounded-2xl bg-gradient-to-br from-orange-600 to-amber-600 text-white shadow-2xl shadow-orange-500/40 flex items-center justify-center"
          >
            <Plus className="size-7" />
          </motion.button>
        )}
      </AnimatePresence>
    </motion.div>
  );
}


function EmptyState({ text, icon: Icon }: any) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
      <div className="size-20 rounded-3xl bg-muted/30 flex items-center justify-center">
        <Icon className="size-10 text-muted-foreground/30" />
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-black text-foreground uppercase">Sanidad Limpia</h3>
        <p className="text-xs text-muted-foreground max-w-[200px]">{text}</p>
      </div>
    </div>
  );
}
