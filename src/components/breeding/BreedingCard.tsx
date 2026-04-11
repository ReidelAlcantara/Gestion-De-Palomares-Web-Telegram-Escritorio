// ============================================
// TARJETA DE REPRODUCCIÓN - PalomaGest
// Componente de tarjeta glassmorphism que muestra la
// información resumida de una reproducción.
//
// Muestra:
// - Nombres del macho y hembra con iconos de sexo
// - Badge de estado con color codificado
// - Fechas de huevos (si registradas)
// - Información de corredores (si aplica)
// - Cantidad de pichones nacidos
// - Al tocar → navega al detalle de la reproducción
// ============================================
'use client';

import { motion } from 'framer-motion';
import { Heart, Egg, Baby, Users, AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/store/app-store';

// ============================================
// Interfaz de datos de la reproducción
// ============================================
export interface BreedingCardData {
  id: string;
  maleId: string;
  femaleId: string;
  firstEggDate: string | null;
  secondEggDate: string | null;
  expectedHatchDate: string | null;
  useFosters: boolean;
  fosterMaleId: string | null;
  fosterFemaleId: string | null;
  state: string;
  notes: string | null;
  chickCount: number;
  male: { id: string; name: string; color: string; sex: string; role: string };
  female: { id: string; name: string; color: string; sex: string; role: string };
  fosterMale: { id: string; name: string; color: string } | null;
  fosterFemale: { id: string; name: string; color: string } | null;
}

// ============================================
// Props del componente
// ============================================
interface BreedingCardProps {
  breeding: BreedingCardData;
  index?: number;
}

// ============================================
// Colores y etiquetas para cada estado
// ============================================
const STATE_STYLES: Record<string, { bg: string; text: string; label: string }> = {
  CROSS_REGISTERED: { bg: 'bg-blue-500/15', text: 'text-blue-600 dark:text-blue-400', label: 'Cruce Registrado' },
  EGGS_LAID: { bg: 'bg-amber-500/15', text: 'text-amber-600 dark:text-amber-400', label: 'Huevos Puestos' },
  INCUBATING: { bg: 'bg-purple-500/15', text: 'text-purple-600 dark:text-purple-400', label: 'Incubando' },
  CHICKS_BORN: { bg: 'bg-green-500/15', text: 'text-green-600 dark:text-green-400', label: 'Pichones Nacidos' },
  COMPLETED: { bg: 'bg-emerald-500/15', text: 'text-emerald-600 dark:text-emerald-400', label: 'Completada' },
  FAILED: { bg: 'bg-red-500/15', text: 'text-red-600 dark:text-red-400', label: 'Fallida' },
};

// ============================================
// Formatear fecha a formato corto en español
// ============================================
function formatDate(dateStr: string | null): string | null {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}

// ============================================
// Componente BreedingCard
// ============================================
export function BreedingCard({ breeding, index = 0 }: BreedingCardProps) {
  const navigate = useAppStore((s) => s.navigate);
  const setSelectedBreedingId = useAppStore((s) => s.setSelectedBreedingId);

  const stateStyle = STATE_STYLES[breeding.state] || STATE_STYLES.CROSS_REGISTERED;

  // Navegar al detalle al tocar la tarjeta
  const handleTap = () => {
    setSelectedBreedingId(breeding.id);
    navigate('reproduccion-detail');
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06, duration: 0.3, ease: 'easeOut' }}
      whileTap={{ scale: 0.97 }}
      whileHover={{
        y: -2,
        boxShadow: '0 8px 25px -5px rgba(0, 0, 0, 0.1)',
      }}
      onClick={handleTap}
      className="glass-card overflow-hidden cursor-pointer transition-shadow"
    >
      <div className="p-3">
        {/* Fila superior: Icono + Pareja + Badge de estado */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex-shrink-0 size-9 rounded-lg bg-pink-500/10 flex items-center justify-center">
              <Heart className="size-[18px] text-pink-500" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground truncate">
                {breeding.male.name} <span className="text-muted-foreground mx-0.5">×</span> {breeding.female.name}
              </p>
              <div className="flex items-center gap-1 mt-0.5">
                <span className="text-[10px] text-muted-foreground">♂ {breeding.male.color}</span>
                <span className="text-[10px] text-muted-foreground">•</span>
                <span className="text-[10px] text-muted-foreground">♀ {breeding.female.color}</span>
              </div>
            </div>
          </div>
          <Badge
            variant="secondary"
            className={`flex-shrink-0 text-[10px] px-1.5 py-0 h-5 font-medium rounded-md ${stateStyle.bg} ${stateStyle.text}`}
          >
            {stateStyle.label}
          </Badge>
        </div>

        {/* Fechas de huevos */}
        {(breeding.firstEggDate || breeding.secondEggDate) && (
          <div className="mt-2.5 flex items-center gap-3">
            {breeding.firstEggDate && (
              <div className="flex items-center gap-1">
                <Egg className="size-3 text-amber-500" />
                <span className="text-xs text-muted-foreground">
                  1er: {formatDate(breeding.firstEggDate)}
                </span>
              </div>
            )}
            {breeding.secondEggDate && (
              <div className="flex items-center gap-1">
                <Egg className="size-3 text-amber-500" />
                <span className="text-xs text-muted-foreground">
                  2do: {formatDate(breeding.secondEggDate)}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Información de corredores */}
        {breeding.useFosters && (breeding.fosterMale || breeding.fosterFemale) && (
          <div className="mt-2 flex items-center gap-1">
            <Users className="size-3 text-violet-500" />
            <span className="text-[10px] text-violet-500 font-medium">
              Corredores: {breeding.fosterMale?.name || '?'} × {breeding.fosterFemale?.name || '?'}
            </span>
          </div>
        )}

        {/* Conteo de pichones o indicador de fallida */}
        <div className="mt-2 flex items-center justify-between">
          {breeding.state === 'FAILED' ? (
            <div className="flex items-center gap-1">
              <AlertTriangle className="size-3 text-destructive" />
              <span className="text-[10px] text-destructive">Fallida</span>
            </div>
          ) : breeding.chickCount > 0 ? (
            <div className="flex items-center gap-1">
              <Baby className="size-3 text-green-500" />
              <span className="text-xs text-muted-foreground">
                {breeding.chickCount} pichón{breeding.chickCount !== 1 ? 'es' : ''}
              </span>
            </div>
          ) : null}

          {/* Fecha esperada de eclosión */}
          {breeding.expectedHatchDate && !breeding.chickCount && breeding.state !== 'FAILED' && breeding.state !== 'COMPLETED' && (
            <span className="text-[10px] text-purple-500 font-medium">
              Eclosión: {formatDate(breeding.expectedHatchDate)}
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );
}
