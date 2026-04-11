// ============================================
// PANTALLA DE DETALLE DE CAPTURAS - PalomaGest
// Muestra el detalle completo de capturas de una
// paloma captora específica.
//
// Contenido:
//   - Cabecera: foto, nombre, rol y estado de la paloma
//   - Estadísticas: total capturas, este mes, este año
//   - Gráfico de barras por mes (últimos 6 meses)
//   - Lista cronológica de todas las capturas:
//     - Fecha, hora, nombre capturada, anilla
//     - Color, sexo, clima, observaciones
//   - Botón volver atrás
// ============================================
'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Bird,
  Calendar,
  Clock,
  CloudSun,
  Tag,
  Palette,
  FileText,
  Target,
  TrendingUp,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useAppStore } from '@/store/app-store';
import { conditionRoleGender, getRoleColor, getSexLabel } from '@/lib/age-calculator';

// ============================================
// Interfaz para los datos de estadísticas
// ============================================
interface CaptureStats {
  total: number;
  thisMonth: number;
  thisYear: number;
  lastCaptureDate: string | null;
  monthlyCounts: { month: string; count: number }[];
}

// ============================================
// Interfaz para una captura individual
// ============================================
interface CaptureItem {
  id: string;
  capturedName: string;
  ringNumber: string | null;
  capturedColor: string;
  capturedSex: string;
  capturedBreed: string | null;
  captureDate: string;
  captureTime: string | null;
  weatherConditions: string | null;
  observations: string | null;
}

// ============================================
// Interfaz para los datos de la paloma
// ============================================
interface PigeonData {
  id: string;
  name: string;
  color: string;
  role: string;
  sex: string;
  photo: string | null;
  status: string;
}

export function CaptureDetailScreen() {
  const goBack = useAppStore((s) => s.goBack);
  const selectedPigeonId = useAppStore((s) => s.selectedPigeonId);

  const [loading, setLoading] = useState(true);
  const [pigeon, setPigeon] = useState<PigeonData | null>(null);
  const [captures, setCaptures] = useState<CaptureItem[]>([]);
  const [stats, setStats] = useState<CaptureStats | null>(null);

  // ============================================
  // Cargar datos de capturas de la paloma
  // ============================================
  useEffect(() => {
    if (!selectedPigeonId) {
      setLoading(false);
      return;
    }

    async function fetchData() {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/captures/by-pigeon?pigeonId=${selectedPigeonId}`
        );
        if (res.ok) {
          const data = await res.json();
          setPigeon(data.pigeon);
          setCaptures(data.captures);
          setStats(data.stats);
        }
      } catch (error) {
        console.error('Error al cargar capturas:', error);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, [selectedPigeonId]);

  // ============================================
  // Calcular el valor máximo para el gráfico de barras
  // ============================================
  const maxCount = stats
    ? Math.max(...stats.monthlyCounts.map((m) => m.count), 1)
    : 1;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="min-h-screen bg-background"
    >
      {/* Cabecera con botón volver */}
      <div className="sticky top-0 z-10 glass-card rounded-none border-x-0 border-t-0 px-4 py-3">
        <div className="flex items-center gap-3">
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={goBack}
            className="size-8 flex items-center justify-center rounded-lg hover:bg-muted"
          >
            <ArrowLeft className="size-5 text-foreground" />
          </motion.button>
          <h1 className="text-lg font-bold text-foreground">Capturas</h1>
        </div>
      </div>

      {loading ? (
        // Skeleton de carga
        <div className="px-4 py-4 space-y-4">
          <Skeleton className="h-24 w-full rounded-xl" />
          <div className="grid grid-cols-3 gap-3">
            <Skeleton className="h-20 rounded-xl" />
            <Skeleton className="h-20 rounded-xl" />
            <Skeleton className="h-20 rounded-xl" />
          </div>
          <Skeleton className="h-32 w-full rounded-xl" />
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      ) : !pigeon || !stats ? (
        // Sin datos
        <div className="flex flex-col items-center justify-center px-4 mt-20">
          <Bird className="size-12 text-muted-foreground/30" />
          <p className="text-sm text-muted-foreground mt-3">
            No se encontraron datos de la paloma
          </p>
          <button
            onClick={goBack}
            className="mt-4 text-sm text-primary font-medium"
          >
            Volver atrás
          </button>
        </div>
      ) : (
        <div className="px-4 py-4 space-y-5 pb-8">
          {/* Cabecera de la paloma captora */}
          <div className="glass-card rounded-xl p-4">
            <div className="flex items-center gap-3">
              {pigeon.photo ? (
                <img
                  src={pigeon.photo}
                  alt={pigeon.name}
                  className="size-14 rounded-xl object-cover"
                />
              ) : (
                <div className="size-14 rounded-xl bg-gradient-to-br from-cyan-500/20 to-teal-500/20 flex items-center justify-center">
                  <Bird className="size-7 text-cyan-500" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <h2 className="text-base font-bold text-foreground truncate">
                  {pigeon.name}
                </h2>
                <div className="flex items-center gap-2 mt-1">
                  <Badge
                    variant="secondary"
                    className={`text-[10px] px-1.5 py-0 rounded-full border-0 ${getRoleColor(pigeon.role)}`}
                  >
                    {conditionRoleGender(pigeon.role, pigeon.sex)}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {pigeon.color}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Tarjetas de estadísticas */}
          <div className="grid grid-cols-3 gap-3">
            <div className="glass-card rounded-xl p-3 text-center">
              <Target className="size-4 text-cyan-500 mx-auto mb-1" />
              <p className="text-lg font-bold text-foreground">{stats.total}</p>
              <p className="text-[10px] text-muted-foreground">Total</p>
            </div>
            <div className="glass-card rounded-xl p-3 text-center">
              <TrendingUp className="size-4 text-emerald-500 mx-auto mb-1" />
              <p className="text-lg font-bold text-foreground">{stats.thisMonth}</p>
              <p className="text-[10px] text-muted-foreground">Este Mes</p>
            </div>
            <div className="glass-card rounded-xl p-3 text-center">
              <Calendar className="size-4 text-primary mx-auto mb-1" />
              <p className="text-lg font-bold text-foreground">{stats.thisYear}</p>
              <p className="text-[10px] text-muted-foreground">Este Año</p>
            </div>
          </div>

          {/* Gráfico de barras por mes */}
          {stats.monthlyCounts.length > 0 && (
            <div className="glass-card rounded-xl p-4">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">
                Capturas por Mes
              </h3>
              <div className="flex items-end justify-between gap-1 h-24">
                {stats.monthlyCounts.map((m, i) => (
                  <div key={i} className="flex-1 flex flex-col items-center gap-1">
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: `${(m.count / maxCount) * 100}%` }}
                      transition={{ delay: i * 0.05, duration: 0.3 }}
                      className="w-full rounded-t-sm bg-gradient-to-t from-cyan-500 to-teal-400 min-h-[2px]"
                    />
                    <span className="text-[8px] text-muted-foreground">{m.count > 0 ? m.count : ''}</span>
                    <span className="text-[8px] text-muted-foreground leading-none">
                      {m.month.split(' ')[0]}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Lista cronológica de capturas */}
          <div>
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3 px-1">
              Historial de Capturas
            </h3>

            {captures.length === 0 ? (
              <div className="glass-card rounded-xl p-6 text-center">
                <Target className="size-8 text-muted-foreground/30 mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">
                  Esta paloma aún no tiene capturas registradas
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {captures.map((capture, index) => (
                  <motion.div
                    key={capture.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.05 }}
                    className="glass-card rounded-xl p-4 space-y-2"
                  >
                    {/* Nombre y fecha de la captura */}
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {capture.capturedName}
                        </p>
                        {capture.capturedBreed && (
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {capture.capturedBreed}
                          </p>
                        )}
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-xs font-medium text-foreground">
                          {new Date(capture.captureDate).toLocaleDateString('es-ES', {
                            day: 'numeric',
                            month: 'short',
                          })}
                        </p>
                        {capture.captureTime && (
                          <p className="text-[10px] text-muted-foreground">
                            {capture.captureTime}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Detalles de la captura */}
                    <div className="flex flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Palette className="size-3" />
                        {capture.capturedColor}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        {getSexLabel(capture.capturedSex)}
                      </span>
                      {capture.ringNumber && (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <Tag className="size-3" />
                          {capture.ringNumber}
                        </span>
                      )}
                      {capture.weatherConditions && (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <CloudSun className="size-3" />
                          {capture.weatherConditions}
                        </span>
                      )}
                    </div>

                    {/* Observaciones si existen */}
                    {capture.observations && (
                      <p className="text-xs text-muted-foreground pt-1 border-t border-border/50">
                        {capture.observations}
                      </p>
                    )}
                  </motion.div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </motion.div>
  );
}
