// ============================================
// CAPTURAS SCREEN - Módulo 4 - PalomaGest
// Pantalla principal del módulo de Registro de Capturas.
// Muestra:
//   - Cabecera con título y botón de agregar (+)
//   - Estadísticas resumen (total, mejor captor, este mes)
//   - Capturas agrupadas por paloma captora
//   - Cada grupo como CaptureGroupCard
//   - Estado vacío con mensaje alentador cuando no hay datos
//   - Barra de búsqueda para filtrar
// ============================================
'use client';

import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Target, Plus, Search, Trophy, TrendingUp, Calendar } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAppStore } from '@/store/app-store';
import { CaptureGroupCard } from '@/components/capture/CaptureGroupCard';

// ============================================
// Interfaz para los datos de una captura de la API
// ============================================
interface CaptureData {
  id: string;
  capturerPigeonId: string;
  capturedName: string;
  ringNumber: string | null;
  capturedColor: string;
  capturedSex: string;
  capturedBreed: string | null;
  captureDate: string;
  captureTime: string | null;
  weatherConditions: string | null;
  observations: string | null;
  capturerPigeon: {
    id: string;
    name: string;
    color: string;
    role: string;
    sex: string;
    photo: string | null;
    status: string;
  };
}

// ============================================
// Interfaz para un grupo de capturas (agregado por paloma)
// ============================================
interface CaptureGroup {
  pigeonId: string;
  pigeonName: string;
  pigeonPhoto: string | null;
  pigeonRole: string;
  pigeonSex: string;
  pigeonColor: string;
  captureCount: number;
  lastCaptureDate: string | null;
}

export function CapturasScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const setSelectedPigeonId = useAppStore((s) => s.setSelectedPigeonId);

  const [loading, setLoading] = useState(true);
  const [captures, setCaptures] = useState<CaptureData[]>([]);
  const [searchTerm, setSearchTerm] = useState('');

  // ============================================
  // Cargar capturas desde la API
  // ============================================
  useEffect(() => {
    async function loadCaptures() {
      setLoading(true);
      try {
        const res = await fetch('/api/captures');
        if (res.ok) {
          const data: CaptureData[] = await res.json();
          setCaptures(data);
        }
      } catch (error) {
        console.error('Error al cargar capturas:', error);
      } finally {
        setLoading(false);
      }
    }
    loadCaptures();
  }, []);

  // ============================================
  // Agrupar capturas por paloma captora
  // ============================================
  const groups = useMemo(() => {
    const filtered = searchTerm.trim()
      ? captures.filter(
          (c) =>
            c.capturedName.toLowerCase().includes(searchTerm.toLowerCase()) ||
            c.capturerPigeon.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
            (c.ringNumber && c.ringNumber.toLowerCase().includes(searchTerm.toLowerCase()))
        )
      : captures;

    const groupMap = new Map<string, CaptureGroup>();

    for (const c of filtered) {
      const key = c.capturerPigeonId;
      const existing = groupMap.get(key);

      if (existing) {
        existing.captureCount++;
        // Actualizar la fecha más reciente si corresponde
        if (c.captureDate > (existing.lastCaptureDate || '')) {
          existing.lastCaptureDate = c.captureDate;
        }
      } else {
        groupMap.set(key, {
          pigeonId: c.capturerPigeonId,
          pigeonName: c.capturerPigeon.name,
          pigeonPhoto: c.capturerPigeon.photo,
          pigeonRole: c.capturerPigeon.role,
          pigeonSex: c.capturerPigeon.sex,
          pigeonColor: c.capturerPigeon.color,
          captureCount: 1,
          lastCaptureDate: c.captureDate,
        });
      }
    }

    // Ordenar grupos por número de capturas (mayor primero)
    return Array.from(groupMap.values()).sort(
      (a, b) => b.captureCount - a.captureCount
    );
  }, [captures, searchTerm]);

  // ============================================
  // Calcular estadísticas generales
  // ============================================
  const totalCaptures = captures.length;
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();
  const thisMonthCount = captures.filter((c) => {
    const date = new Date(c.captureDate);
    return date.getMonth() === currentMonth && date.getFullYear() === currentYear;
  }).length;

  // Mejor captor (paloma con más capturas)
  const bestCaptor = groups.length > 0 ? groups[0] : null;

  // ============================================
  // Navegar al detalle de capturas de una paloma
  // ============================================
  const handleGroupClick = (pigeonId: string) => {
    setSelectedPigeonId(pigeonId);
    navigate('capturas-detail');
  };

  // ============================================
  // Renderizar estado de carga
  // ============================================
  if (loading) {
    return (
      <div className="min-h-screen pb-6">
        <div className="px-4 pt-4 pb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Skeleton className="size-9 rounded-lg" />
            <Skeleton className="h-6 w-40" />
          </div>
        </div>
        <div className="px-4 mt-4 grid grid-cols-3 gap-3">
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
        </div>
        <div className="px-4 mt-4 space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.3 }}
      className="min-h-screen pb-6"
    >
      {/* Cabecera del módulo */}
      <div className="px-4 pt-4 pb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex items-center justify-center size-9 rounded-lg bg-cyan-500/10">
            <Target className="size-[18px] text-cyan-500" />
          </div>
          <h1 className="text-xl font-bold text-foreground">Registro de Capturas</h1>
        </div>
        <motion.div whileTap={{ scale: 0.9 }}>
          <Button
            size="icon"
            className="rounded-lg bg-gradient-to-br from-cyan-500 to-teal-500 text-white"
            onClick={() => navigate('capturas-add')}
          >
            <Plus className="size-5" />
          </Button>
        </motion.div>
      </div>

      {/* Estadísticas resumen */}
      {totalCaptures > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="px-4 mt-4 grid grid-cols-3 gap-3"
        >
          <div className="glass-card p-3 text-center">
            <Target className="size-4 text-cyan-500 mx-auto mb-1" />
            <p className="text-lg font-bold text-foreground">{totalCaptures}</p>
            <p className="text-[10px] text-muted-foreground">Total</p>
          </div>
          <div className="glass-card p-3 text-center">
            <TrendingUp className="size-4 text-emerald-500 mx-auto mb-1" />
            <p className="text-lg font-bold text-foreground">{thisMonthCount}</p>
            <p className="text-[10px] text-muted-foreground">Este Mes</p>
          </div>
          <div className="glass-card p-3 text-center">
            <Trophy className="size-4 text-amber-500 mx-auto mb-1" />
            <p className="text-sm font-bold text-foreground truncate">
              {bestCaptor?.pigeonName || '—'}
            </p>
            <p className="text-[10px] text-muted-foreground">Mejor Captor</p>
          </div>
        </motion.div>
      )}

      {/* Barra de búsqueda (solo si hay datos) */}
      {totalCaptures > 0 && (
        <div className="px-4 mt-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              placeholder="Buscar captura..."
              className="pl-9 rounded-lg glass-card border-0"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
      )}

      {/* Lista de grupos de capturas */}
      {groups.length > 0 ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.2 }}
          className="px-4 mt-4 space-y-3"
        >
          <AnimatePresence mode="popLayout">
            {groups.map((group, index) => (
              <motion.div
                key={group.pigeonId}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ delay: index * 0.05 }}
              >
                <CaptureGroupCard
                  pigeonId={group.pigeonId}
                  pigeonName={group.pigeonName}
                  pigeonPhoto={group.pigeonPhoto}
                  pigeonRole={group.pigeonRole}
                  pigeonSex={group.pigeonSex}
                  pigeonColor={group.pigeonColor}
                  captureCount={group.captureCount}
                  lastCaptureDate={group.lastCaptureDate}
                  onClick={() => handleGroupClick(group.pigeonId)}
                />
              </motion.div>
            ))}
          </AnimatePresence>
        </motion.div>
      ) : (
        /* Estado vacío */
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="flex flex-col items-center justify-center px-4 mt-16"
        >
          <motion.div
            animate={{ y: [0, -8, 0] }}
            transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
            className="size-20 rounded-2xl bg-gradient-to-br from-cyan-500/10 to-teal-500/10 flex items-center justify-center mb-4"
          >
            <Target className="size-10 text-cyan-500/40" strokeWidth={1.5} />
          </motion.div>
          <h2 className="text-lg font-semibold text-foreground">
            {searchTerm ? 'Sin resultados' : 'No hay datos aún'}
          </h2>
          <p className="text-sm text-muted-foreground text-center mt-1 max-w-[250px]">
            {searchTerm
              ? 'No se encontraron capturas con ese término de búsqueda'
              : 'Registra la primera captura de tus palomos seductores'}
          </p>
          {!searchTerm && (
            <Button
              className="mt-4 rounded-lg bg-gradient-to-r from-cyan-500 to-teal-500 text-white"
              onClick={() => navigate('capturas-add')}
            >
              <Plus className="size-4 mr-1" />
              Nueva Captura
            </Button>
          )}
        </motion.div>
      )}
    </motion.div>
  );
}
