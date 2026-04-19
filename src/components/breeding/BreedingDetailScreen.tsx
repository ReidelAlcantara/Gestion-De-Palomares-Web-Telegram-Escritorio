// ============================================
// PANTALLA DE DETALLE DE REPRODUCCIÓN - PalomaGest
// Muestra toda la información de una reproducción:
// - Cabecera con estado y badges
// - Información del macho y hembra (con links a perfiles)
// - Información de corredores (si aplica)
// - Timeline visual del progreso de la reproducción
// - Lista de pichones nacidos (con links a perfiles)
// - Botón para registrar pichones
// - Botón para avanzar estado / marcar como fallida
// ============================================
'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Heart,
  Egg,
  Baby,
  CheckCircle2,
  XCircle,
  Calendar,
  Users,
  FileText,
  ChevronRight,
  AlertTriangle,
  Plus,
  Bird,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import type { BreedingCardData } from './BreedingCard';
import { apiFetch } from '@/lib/api';

// ============================================
// Interfaz extendida para el detalle
// ============================================
interface BreedingDetail extends BreedingCardData {
  expectedHatchDate: string | null;
  failedReason: string | null;
  createdAt: string;
  chicks: {
    id: string;
    name: string;
    color: string;
    sex: string;
    role: string;
    birthDate: string | null;
    status: string;
    photo: string | null;
    age: { value: number; unit: string; label: string } | null;
  }[];
}

// ============================================
// Estados y configuración visual del timeline
// ============================================
const TIMELINE_STEPS = [
  { key: 'CROSS_REGISTERED', label: 'Cruce', icon: Heart, color: 'bg-blue-500' },
  { key: 'EGGS_LAID', label: 'Huevos', icon: Egg, color: 'bg-amber-500' },
  { key: 'INCUBATING', label: 'Incubación', icon: Calendar, color: 'bg-purple-500' },
  { key: 'CHICKS_BORN', label: 'Nacimiento', icon: Baby, color: 'bg-green-500' },
  { key: 'COMPLETED', label: 'Completada', icon: CheckCircle2, color: 'bg-emerald-500' },
];

const STATE_STYLES: Record<string, { bg: string; text: string; label: string }> = {
  CROSS_REGISTERED: { bg: 'bg-blue-500/15', text: 'text-blue-600 dark:text-blue-400', label: 'Cruce Registrado' },
  EGGS_LAID: { bg: 'bg-amber-500/15', text: 'text-amber-600 dark:text-amber-400', label: 'Huevos Puestos' },
  INCUBATING: { bg: 'bg-purple-500/15', text: 'text-purple-600 dark:text-purple-400', label: 'Incubando' },
  CHICKS_BORN: { bg: 'bg-green-500/15', text: 'text-green-600 dark:text-green-400', label: 'Pichones Nacidos' },
  COMPLETED: { bg: 'bg-emerald-500/15', text: 'text-emerald-600 dark:text-emerald-400', label: 'Completada' },
  FAILED: { bg: 'bg-red-500/15', text: 'text-red-600 dark:text-red-400', label: 'Fallida' },
};

// ============================================
// Obtener el índice del paso actual en el timeline
// ============================================
function getStepIndex(state: string): number {
  if (state === 'COMPLETED') return TIMELINE_STEPS.length - 1;
  if (state === 'FAILED') return -1;
  const idx = TIMELINE_STEPS.findIndex((s) => s.key === state);
  return idx;
}

export function BreedingDetailScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const selectedBreedingId = useAppStore((s) => s.selectedBreedingId);
  const setSelectedPigeonId = useAppStore((s) => s.setSelectedPigeonId);

  const [breeding, setBreeding] = useState<BreedingDetail | null>(null);
  const [loading, setLoading] = useState(true);

  // Estado para el diálogo de registrar pichón
  const [showChickDialog, setShowChickDialog] = useState(false);
  const [chickName, setChickName] = useState('');
  const [chickBirthDate, setChickBirthDate] = useState('');
  const [isSubmittingChick, setIsSubmittingChick] = useState(false);

  // Estado para el diálogo de fallida
  const [showFailDialog, setShowFailDialog] = useState(false);
  const [failReason, setFailReason] = useState('');
  const [isFailing, setIsFailing] = useState(false);

  // ============================================
  // Cargar detalle de la reproducción
  // ============================================
  const loadBreeding = useCallback(async () => {
    if (!selectedBreedingId) return;
    setLoading(true);
    try {
      const res = await apiFetch(`/api/breedings/${selectedBreedingId}`);
      if (res.ok) {
        const data = await res.json();
        setBreeding(data);
      } else {
        toast.error('Error al cargar la reproducción');
        navigate('reproduccion');
      }
    } catch {
      toast.error('Error de conexión');
    } finally {
      setLoading(false);
    }
  }, [selectedBreedingId, navigate]);

  useEffect(() => {
    loadBreeding();
  }, [loadBreeding]);

  // ============================================
  // Avanzar al siguiente estado
  // ============================================
  const handleAdvanceState = async () => {
    if (!breeding) return;
    const nextStates: Record<string, string> = {
      CROSS_REGISTERED: 'EGGS_LAID',
      EGGS_LAID: 'INCUBATING',
      INCUBATING: 'CHICKS_BORN',
      CHICKS_BORN: 'COMPLETED',
    };
    const next = nextStates[breeding.state];
    if (!next) return;

    try {
      const res = await apiFetch(`/api/breedings/${breeding.id}/state`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: next }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Error al cambiar estado');
        return;
      }
      toast.success(data.message);
      loadBreeding();
    } catch {
      toast.error('Error de conexión');
    }
  };

  // ============================================
  // Marcar como fallida
  // ============================================
  const handleFail = async () => {
    if (!breeding) return;
    setIsFailing(true);
    try {
      const res = await apiFetch(`/api/breedings/${breeding.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ failedReason: failReason.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Error al marcar como fallida');
        setIsFailing(false);
        return;
      }
      toast.success('Reproducción marcada como fallida');
      setShowFailDialog(false);
      loadBreeding();
    } catch {
      toast.error('Error de conexión');
    } finally {
      setIsFailing(false);
    }
  };

  // ============================================
  // Registrar pichón
  // ============================================
  const handleRegisterChick = async () => {
    if (!breeding) return;
    setIsSubmittingChick(true);
    try {
      const res = await apiFetch(`/api/breedings/${breeding.id}/register-chick`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chicks: [{ name: chickName.trim() || undefined, birthDate: chickBirthDate || undefined }],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Error al registrar pichón');
        setIsSubmittingChick(false);
        return;
      }
      toast.success(data.message);
      setShowChickDialog(false);
      setChickName('');
      setChickBirthDate('');
      loadBreeding();
    } catch {
      toast.error('Error de conexión');
    } finally {
      setIsSubmittingChick(false);
    }
  };

  // Navegar al perfil de una paloma
  const goToPigeon = (pigeonId: string) => {
    setSelectedPigeonId(pigeonId);
    navigate('mi-palomar-profile');
  };

  // ============================================
  // Pantalla de carga
  // ============================================
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin size-6 border-2 border-pink-500 border-t-transparent rounded-full" />
      </div>
    );
  }

  if (!breeding) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Reproducción no encontrada</p>
      </div>
    );
  }

  const stateStyle = STATE_STYLES[breeding.state] || STATE_STYLES.CROSS_REGISTERED;
  const currentStepIndex = getStepIndex(breeding.state);
  const isFailed = breeding.state === 'FAILED';
  const isCompleted = breeding.state === 'COMPLETED';
  const nextStates: Record<string, string> = {
    CROSS_REGISTERED: 'EGGS_LAID',
    EGGS_LAID: 'INCUBATING',
    INCUBATING: 'CHICKS_BORN',
    CHICKS_BORN: 'COMPLETED',
  };
  const nextLabel: Record<string, string> = {
    CROSS_REGISTERED: 'Huevos Puestos',
    EGGS_LAID: 'Incubando',
    INCUBATING: 'Pichones Nacidos',
    CHICKS_BORN: 'Completar',
  };

  function formatDate(dateStr: string | null): string | null {
    if (!dateStr) return null;
    return new Date(dateStr).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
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
          onClick={() => navigate('reproduccion')}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="size-4" />
          Volver a Reproducción
        </motion.button>
      </div>

      {/* Cabecera con estado */}
      <div className="px-4 mt-3">
        <div className="flex items-center justify-between">
          <Badge
            variant="secondary"
            className={`text-xs px-2.5 py-1 font-medium rounded-lg ${stateStyle.bg} ${stateStyle.text}`}
          >
            {stateStyle.label}
          </Badge>
          <span className="text-[10px] text-muted-foreground">
            {formatDate(breeding.createdAt)}
          </span>
        </div>
      </div>

      {/* Timeline visual */}
      <div className="px-4 mt-5">
        <div className="glass-card rounded-xl p-4">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Progreso</p>
          <div className="flex items-center justify-between">
            {TIMELINE_STEPS.map((step, idx) => {
              const isReached = !isFailed && idx <= currentStepIndex;
              const isCurrent = !isFailed && idx === currentStepIndex;
              const Icon = step.icon;
              return (
                <div key={step.key} className="flex items-center flex-1 last:flex-none">
                  <div className="flex flex-col items-center">
                    <div
                      className={`
                        size-8 rounded-full flex items-center justify-center transition-all
                        ${isReached ? step.color + ' text-white' : 'bg-muted text-muted-foreground'}
                        ${isCurrent ? 'ring-2 ring-offset-2 ring-offset-background ring-current scale-110' : ''}
                      `}
                    >
                      <Icon className="size-4" />
                    </div>
                    <span className={`text-[9px] mt-1 ${isReached ? 'text-foreground font-medium' : 'text-muted-foreground'}`}>
                      {step.label}
                    </span>
                  </div>
                  {/* Línea conectora entre pasos */}
                  {idx < TIMELINE_STEPS.length - 1 && (
                    <div
                      className={`
                        flex-1 h-0.5 mx-1 rounded-full transition-all
                        ${!isFailed && idx < currentStepIndex ? 'bg-primary' : 'bg-muted'}
                      `}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Indicador de fallida */}
          {isFailed && (
            <div className="mt-3 flex items-center gap-2 p-2 rounded-lg bg-destructive/10">
              <XCircle className="size-4 text-destructive" />
              <span className="text-xs text-destructive font-medium">Reproducción fallida</span>
              {breeding.failedReason && (
                <span className="text-xs text-destructive/70">— {breeding.failedReason}</span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Información de la pareja */}
      <div className="px-4 mt-4">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Pareja Reproductora</p>
        <div className="grid grid-cols-2 gap-3">
          {/* Macho */}
          <motion.div
            whileTap={{ scale: 0.97 }}
            onClick={() => goToPigeon(breeding.male.id)}
            className="glass-card rounded-xl p-3 cursor-pointer"
          >
            <div className="flex items-center gap-2 mb-1.5">
              <div className="size-8 rounded-lg bg-blue-500/10 flex items-center justify-center">
                <Bird className="size-4 text-blue-500" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground truncate">{breeding.male.name}</p>
                <p className="text-[10px] text-muted-foreground">♂ Macho</p>
              </div>
            </div>
            <p className="text-[10px] text-muted-foreground">{breeding.male.color} · {breeding.male.role}</p>
          </motion.div>

          {/* Hembra */}
          <motion.div
            whileTap={{ scale: 0.97 }}
            onClick={() => goToPigeon(breeding.female.id)}
            className="glass-card rounded-xl p-3 cursor-pointer"
          >
            <div className="flex items-center gap-2 mb-1.5">
              <div className="size-8 rounded-lg bg-pink-500/10 flex items-center justify-center">
                <Bird className="size-4 text-pink-500" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground truncate">{breeding.female.name}</p>
                <p className="text-[10px] text-muted-foreground">♀ Hembra</p>
              </div>
            </div>
            <p className="text-[10px] text-muted-foreground">{breeding.female.color} · {breeding.female.role}</p>
          </motion.div>
        </div>
      </div>

      {/* Corredores */}
      {breeding.useFosters && (breeding.fosterMale || breeding.fosterFemale) && (
        <div className="px-4 mt-4">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
            <Users className="size-3 inline mr-1" />
            Corredores
          </p>
          <div className="glass-card rounded-xl p-3">
            <div className="flex items-center gap-4">
              {breeding.fosterMale && (
                <motion.div
                  whileTap={{ scale: 0.97 }}
                  onClick={() => goToPigeon(breeding.fosterMale!.id)}
                  className="flex items-center gap-2 cursor-pointer"
                >
                  <div className="size-7 rounded-lg bg-violet-500/10 flex items-center justify-center">
                    <Bird className="size-3.5 text-violet-500" />
                  </div>
                  <div>
                    <p className="text-xs font-medium">{breeding.fosterMale.name}</p>
                    <p className="text-[10px] text-muted-foreground">♂ Corredor</p>
                  </div>
                </motion.div>
              )}
              {breeding.fosterMale && breeding.fosterFemale && (
                <span className="text-muted-foreground">+</span>
              )}
              {breeding.fosterFemale && (
                <motion.div
                  whileTap={{ scale: 0.97 }}
                  onClick={() => goToPigeon(breeding.fosterFemale!.id)}
                  className="flex items-center gap-2 cursor-pointer"
                >
                  <div className="size-7 rounded-lg bg-violet-500/10 flex items-center justify-center">
                    <Bird className="size-3.5 text-violet-500" />
                  </div>
                  <div>
                    <p className="text-xs font-medium">{breeding.fosterFemale.name}</p>
                    <p className="text-[10px] text-muted-foreground">♀ Corredora</p>
                  </div>
                </motion.div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fechas importantes */}
      <div className="px-4 mt-4">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
          <Calendar className="size-3 inline mr-1" />
          Fechas Importantes
        </p>
        <div className="glass-card rounded-xl p-3 space-y-2">
          {breeding.firstEggDate && (
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Primer Huevo</span>
              <span className="text-xs font-medium">{formatDate(breeding.firstEggDate)}</span>
            </div>
          )}
          {breeding.secondEggDate && (
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Segundo Huevo</span>
              <span className="text-xs font-medium">{formatDate(breeding.secondEggDate)}</span>
            </div>
          )}
          {breeding.expectedHatchDate && (
            <div className="flex items-center justify-between">
              <span className="text-xs text-purple-500">Eclosión Esperada</span>
              <span className="text-xs font-medium text-purple-500">{formatDate(breeding.expectedHatchDate)}</span>
            </div>
          )}
          {!breeding.firstEggDate && !breeding.secondEggDate && (
            <p className="text-xs text-muted-foreground text-center">Sin fechas de huevos registradas</p>
          )}
        </div>
      </div>

      {/* Notas */}
      {breeding.notes && (
        <div className="px-4 mt-4">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
            <FileText className="size-3 inline mr-1" />
            Notas
          </p>
          <div className="glass-card rounded-xl p-3">
            <p className="text-sm text-foreground">{breeding.notes}</p>
          </div>
        </div>
      )}

      {/* Pichones nacidos */}
      <div className="px-4 mt-4">
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
            <Baby className="size-3 inline mr-1" />
            Pichones ({breeding.chickCount})
          </p>
          {!isFailed && !isCompleted && (
            <motion.button
              whileTap={{ scale: 0.9 }}
              onClick={() => setShowChickDialog(true)}
              className="flex items-center gap-1 text-xs text-primary font-medium"
            >
              <Plus className="size-3" />
              Registrar
            </motion.button>
          )}
        </div>

        {breeding.chicks.length === 0 ? (
          <div className="glass-card rounded-xl p-4 text-center">
            <Baby className="size-6 text-muted-foreground/30 mx-auto mb-1" />
            <p className="text-xs text-muted-foreground">No hay pichones registrados aún</p>
          </div>
        ) : (
          <div className="space-y-2">
            {breeding.chicks.map((chick) => (
              <motion.div
                key={chick.id}
                whileTap={{ scale: 0.97 }}
                onClick={() => goToPigeon(chick.id)}
                className="glass-card rounded-xl p-3 cursor-pointer flex items-center justify-between"
              >
                <div className="flex items-center gap-2.5">
                  <div className="size-8 rounded-lg bg-green-500/10 flex items-center justify-center">
                    <Baby className="size-4 text-green-500" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">{chick.name}</p>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-muted-foreground">{chick.color}</span>
                      {chick.birthDate && (
                        <span className="text-[10px] text-muted-foreground">• {formatDate(chick.birthDate)}</span>
                      )}
                      {chick.age && (
                        <span className="text-[10px] text-green-500">{chick.age.label}</span>
                      )}
                    </div>
                  </div>
                </div>
                <ChevronRight className="size-4 text-muted-foreground" />
              </motion.div>
            ))}
          </div>
        )}
      </div>

      {/* Botones de acción */}
      {!isFailed && !isCompleted && (
        <div className="fixed bottom-0 left-0 right-0 z-10">
          <div className="max-w-[480px] mx-auto glass-card rounded-none border-x-0 border-b-0 px-4 py-3 space-y-2">
            {/* Botón avanzar estado */}
            {nextStates[breeding.state] && (
              <Button
                className="w-full rounded-lg bg-gradient-to-r from-pink-500 to-rose-500 text-white"
                onClick={handleAdvanceState}
              >
                <CheckCircle2 className="size-4 mr-1.5" />
                Avanzar a: {nextLabel[breeding.state]}
              </Button>
            )}
            {/* Botón registrar pichón */}
            {breeding.state === 'EGGS_LAID' || breeding.state === 'INCUBATING' || breeding.state === 'CHICKS_BORN' ? (
              <Button
                variant="outline"
                className="w-full rounded-lg"
                onClick={() => setShowChickDialog(true)}
              >
                <Plus className="size-4 mr-1.5" />
                Registrar Pichón
              </Button>
            ) : null}
            {/* Botón marcar como fallida */}
            <Button
              variant="outline"
              className="w-full rounded-lg text-destructive border-destructive/30 hover:bg-destructive/10"
              onClick={() => setShowFailDialog(true)}
            >
              <AlertTriangle className="size-4 mr-1.5" />
              Marcar como Fallida
            </Button>
          </div>
        </div>
      )}

      {/* Diálogo para registrar pichón */}
      <Dialog open={showChickDialog} onOpenChange={setShowChickDialog}>
        <DialogContent className="max-w-[400px] mx-auto rounded-xl">
          <DialogHeader>
            <DialogTitle>Registrar Pichón</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-sm">Nombre (opcional)</Label>
              <Input
                value={chickName}
                onChange={(e) => setChickName(e.target.value)}
                placeholder="Se generará automáticamente si lo dejas vacío"
                className="rounded-lg"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm">Fecha de nacimiento (opcional)</Label>
              <Input
                type="date"
                value={chickBirthDate}
                onChange={(e) => setChickBirthDate(e.target.value)}
                className="rounded-lg"
                max={new Date().toISOString().split('T')[0]}
              />
              {!chickBirthDate && (
                <p className="text-xs text-muted-foreground">Se usará la fecha de hoy</p>
              )}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="flex-1 rounded-lg" onClick={() => setShowChickDialog(false)}>
              Cancelar
            </Button>
            <Button
              className="flex-1 rounded-lg bg-gradient-to-r from-green-500 to-emerald-500 text-white"
              onClick={handleRegisterChick}
              disabled={isSubmittingChick}
            >
              {isSubmittingChick ? 'Registrando...' : 'Registrar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Diálogo para confirmar fallida */}
      <Dialog open={showFailDialog} onOpenChange={setShowFailDialog}>
        <DialogContent className="max-w-[400px] mx-auto rounded-xl">
          <DialogHeader>
            <DialogTitle className="text-destructive">Marcar como Fallida</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted-foreground">
              Esta acción no se puede deshacer. La reproducción quedará marcada como fallida permanentemente.
            </p>
            <div className="space-y-1.5">
              <Label className="text-sm">Motivo (opcional)</Label>
              <Input
                value={failReason}
                onChange={(e) => setFailReason(e.target.value)}
                placeholder="Describe por qué falló..."
                className="rounded-lg"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="flex-1 rounded-lg" onClick={() => setShowFailDialog(false)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              className="flex-1 rounded-lg"
              onClick={handleFail}
              disabled={isFailing}
            >
              {isFailing ? 'Marcando...' : 'Confirmar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
