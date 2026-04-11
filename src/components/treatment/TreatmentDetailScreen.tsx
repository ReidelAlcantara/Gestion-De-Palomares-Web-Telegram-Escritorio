// ============================================
// PANTALLA DE DETALLE DE TRATAMIENTO - PalomaGest
// Muestra toda la información de un tratamiento:
// - Cabecera con enfermedad, medicamento y estado
// - Progreso visual (barra + porcentaje)
// - Información del tratamiento: dosis, frecuencia, fechas, duración
// - Veterinario y observaciones
// - Lista de palomas con links a perfiles
// - Botón completar tratamiento
// ============================================
'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Pill,
  Calendar,
  Clock,
  FileText,
  Stethoscope,
  Bird,
  Users,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { useAppStore } from '@/store/app-store';
import { toast } from 'sonner';
import type { TreatmentCardData } from './TreatmentCard';

// ============================================
// Interfaz extendida para el detalle
// ============================================
interface TreatmentDetail extends TreatmentCardData {
  pigeons: {
    id: string;
    name: string;
    color: string;
    sex: string;
    role: string;
    status: string;
    photo: string | null;
  }[];
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function TreatmentDetailScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const selectedTreatmentId = useAppStore((s) => s.selectedTreatmentId);
  const setSelectedPigeonId = useAppStore((s) => s.setSelectedPigeonId);

  const [treatment, setTreatment] = useState<TreatmentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCompleteDialog, setShowCompleteDialog] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);

  // ============================================
  // Cargar detalle del tratamiento
  // ============================================
  const loadTreatment = useCallback(async () => {
    if (!selectedTreatmentId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/treatments/${selectedTreatmentId}`);
      if (res.ok) {
        const data = await res.json();
        setTreatment(data);
      } else {
        toast.error('Error al cargar el tratamiento');
        navigate('tratamientos');
      }
    } catch {
      toast.error('Error de conexión');
    } finally {
      setLoading(false);
    }
  }, [selectedTreatmentId, navigate]);

  useEffect(() => {
    loadTreatment();
  }, [loadTreatment]);

  // ============================================
  // Completar tratamiento prematuramente
  // ============================================
  const handleComplete = async () => {
    if (!treatment) return;
    setIsCompleting(true);
    try {
      const res = await fetch(`/api/treatments/${treatment.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'complete' }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Error al completar');
        setIsCompleting(false);
        return;
      }
      toast.success('Tratamiento completado exitosamente');
      setShowCompleteDialog(false);
      loadTreatment();
    } catch {
      toast.error('Error de conexión');
    } finally {
      setIsCompleting(false);
    }
  };

  const goToPigeon = (pigeonId: string) => {
    setSelectedPigeonId(pigeonId);
    navigate('mi-palomar-profile');
  };

  // Pantalla de carga
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin size-6 border-2 border-orange-500 border-t-transparent rounded-full" />
      </div>
    );
  }

  if (!treatment) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Tratamiento no encontrado</p>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="min-h-screen pb-28"
    >
      {/* Botón volver */}
      <div className="px-4 pt-4">
        <motion.button
          whileTap={{ scale: 0.9 }}
          onClick={() => navigate('tratamientos')}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="size-4" />
          Volver a Tratamientos
        </motion.button>
      </div>

      {/* Cabecera */}
      <div className="px-4 mt-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className={`flex-shrink-0 size-10 rounded-xl flex items-center justify-center ${treatment.isActive ? 'bg-green-500/10' : 'bg-muted'}`}>
              <Pill className={`size-5 ${treatment.isActive ? 'text-green-500' : 'text-muted-foreground'}`} />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-foreground">{treatment.disease}</h1>
              <p className="text-sm text-muted-foreground">{treatment.medication}</p>
            </div>
          </div>
          <Badge
            variant="secondary"
            className={`flex-shrink-0 text-xs px-2 py-1 font-medium rounded-lg ${
              treatment.isActive
                ? 'bg-green-500/15 text-green-600 dark:text-green-400'
                : 'bg-muted text-muted-foreground'
            }`}
          >
            {treatment.isActive ? 'Activo' : 'Finalizado'}
          </Badge>
        </div>
      </div>

      {/* Progreso */}
      <div className="px-4 mt-4">
        <div className="glass-card rounded-xl p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Progreso</span>
            <span className="text-sm font-bold text-foreground">{treatment.progress}%</span>
          </div>
          <div className="h-2 bg-muted rounded-full overflow-hidden">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${treatment.progress}%` }}
              transition={{ duration: 1, ease: 'easeOut' }}
              className={`h-full rounded-full ${
                treatment.isActive
                  ? 'bg-gradient-to-r from-green-500 to-emerald-500'
                  : 'bg-muted-foreground/30'
              }`}
            />
          </div>
          {!treatment.isActive && (
            <div className="mt-2 flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5 text-emerald-500" />
              <span className="text-xs text-emerald-500 font-medium">Tratamiento finalizado</span>
            </div>
          )}
        </div>
      </div>

      {/* Detalles del tratamiento */}
      <div className="px-4 mt-4">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Detalles</p>
        <div className="glass-card rounded-xl p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Pill className="size-3.5 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">Dosis</span>
            </div>
            <span className="text-xs font-medium">{treatment.dosage}</span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Clock className="size-3.5 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">Frecuencia</span>
            </div>
            <span className="text-xs font-medium">{treatment.frequency}</span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Calendar className="size-3.5 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">Fecha Inicio</span>
            </div>
            <span className="text-xs font-medium">{formatDate(treatment.startDate)}</span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Calendar className="size-3.5 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">Fecha Fin</span>
            </div>
            <span className="text-xs font-medium">{formatDate(treatment.endDate)}</span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Clock className="size-3.5 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">Duración</span>
            </div>
            <span className="text-xs font-medium">{treatment.duration} día{treatment.duration !== 1 ? 's' : ''}</span>
          </div>
          {treatment.isAllLoft && (
            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-1.5">
                <Users className="size-3.5 text-orange-500" />
                <span className="text-xs text-orange-500 font-medium">Alcance</span>
              </div>
              <span className="text-xs font-medium text-orange-500">Todo el palomar</span>
            </div>
          )}
        </div>
      </div>

      {/* Veterinario */}
      {treatment.veterinarian && (
        <div className="px-4 mt-4">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
            <Stethoscope className="size-3 inline mr-1" />
            Veterinario
          </p>
          <div className="glass-card rounded-xl p-3">
            <p className="text-sm text-foreground">{treatment.veterinarian}</p>
          </div>
        </div>
      )}

      {/* Observaciones */}
      {treatment.observations && (
        <div className="px-4 mt-4">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
            <FileText className="size-3 inline mr-1" />
            Observaciones
          </p>
          <div className="glass-card rounded-xl p-3">
            <p className="text-sm text-foreground">{treatment.observations}</p>
          </div>
        </div>
      )}

      {/* Palomas del tratamiento */}
      <div className="px-4 mt-4">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
          <Bird className="size-3 inline mr-1" />
          {treatment.isAllLoft ? 'Aplica a Todo el Palomar' : `Palomas (${treatment.pigeons.length})`}
        </p>

        {treatment.isAllLoft ? (
          <div className="glass-card rounded-xl p-4 text-center">
            <Users className="size-6 text-orange-500/40 mx-auto mb-1" />
            <p className="text-xs text-muted-foreground">Este tratamiento se aplica a todas las palomas activas del palomar</p>
          </div>
        ) : treatment.pigeons.length === 0 ? (
          <div className="glass-card rounded-xl p-4 text-center">
            <Bird className="size-6 text-muted-foreground/30 mx-auto mb-1" />
            <p className="text-xs text-muted-foreground">No hay palomas asignadas</p>
          </div>
        ) : (
          <div className="space-y-2">
            {treatment.pigeons.map((pigeon) => (
              <motion.div
                key={pigeon.id}
                whileTap={{ scale: 0.97 }}
                onClick={() => goToPigeon(pigeon.id)}
                className="glass-card rounded-xl p-3 cursor-pointer flex items-center justify-between"
              >
                <div className="flex items-center gap-2.5">
                  <div className="size-8 rounded-lg bg-primary/10 flex items-center justify-center">
                    <Bird className="size-4 text-primary/60" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">{pigeon.name}</p>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-muted-foreground">{pigeon.color}</span>
                      <span className="text-[10px] text-muted-foreground">•</span>
                      <span className="text-[10px] text-muted-foreground">{pigeon.role}</span>
                    </div>
                  </div>
                </div>
                <ChevronRight className="size-4 text-muted-foreground" />
              </motion.div>
            ))}
          </div>
        )}
      </div>

      {/* Botón completar (solo si activo) */}
      {treatment.isActive && (
        <div className="fixed bottom-0 left-0 right-0 z-10">
          <div className="max-w-[480px] mx-auto glass-card rounded-none border-x-0 border-b-0 px-4 py-3">
            <Button
              className="w-full rounded-lg bg-gradient-to-r from-green-500 to-emerald-500 text-white"
              onClick={() => setShowCompleteDialog(true)}
            >
              <CheckCircle2 className="size-4 mr-1.5" />
              Completar Tratamiento
            </Button>
          </div>
        </div>
      )}

      {/* Diálogo de confirmación */}
      <Dialog open={showCompleteDialog} onOpenChange={setShowCompleteDialog}>
        <DialogContent className="max-w-[400px] mx-auto rounded-xl">
          <DialogHeader>
            <DialogTitle>Completar Tratamiento</DialogTitle>
          </DialogHeader>
          <div className="py-2">
            <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-500/10">
              <AlertCircle className="size-4 text-amber-500 flex-shrink-0" />
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Se establecerá la fecha de fin como hoy y el tratamiento quedará marcado como finalizado.
              </p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="flex-1 rounded-lg" onClick={() => setShowCompleteDialog(false)}>
              Cancelar
            </Button>
            <Button
              className="flex-1 rounded-lg bg-gradient-to-r from-green-500 to-emerald-500 text-white"
              onClick={handleComplete}
              disabled={isCompleting}
            >
              {isCompleting ? 'Completando...' : 'Completar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
