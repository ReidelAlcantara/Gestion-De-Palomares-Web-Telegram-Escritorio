// ============================================
// TARJETA DE TRATAMIENTO - PalomaGest
// Componente de tarjeta glassmorphism que muestra la
// información resumida de un tratamiento médico.
//
// Muestra:
// - Nombre de enfermedad y medicamento
// - Fechas de inicio y fin
// - Barra de progreso (% días completados)
// - Indicador de estado (activo=verde, completado=gris)
// - Cantidad de palomas (o "Todo el palomar")
// - Al tocar → navega al detalle del tratamiento
// ============================================
'use client';

import { motion } from 'framer-motion';
import { Pill, Calendar, Bird, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/store/app-store';

// ============================================
// Interfaz de datos del tratamiento
// ============================================
export interface TreatmentCardData {
  id: string;
  disease: string;
  medication: string;
  dosage: string;
  frequency: string;
  startDate: string;
  endDate: string;
  duration: number;
  veterinarian: string | null;
  observations: string | null;
  isAllLoft: boolean;
  createdAt: string;
  progress: number;
  isActive: boolean;
  pigeonCount: number; // -1 = todo el palomar
  pigeons: { id: string; name: string; color: string; sex: string; role: string }[];
}

// ============================================
// Props del componente
// ============================================
interface TreatmentCardProps {
  treatment: TreatmentCardData;
  index?: number;
}

// ============================================
// Formatear fecha corta
// ============================================
function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}

export function TreatmentCard({ treatment, index = 0 }: TreatmentCardProps) {
  const navigate = useAppStore((s) => s.navigate);
  const setSelectedTreatmentId = useAppStore((s) => s.setSelectedTreatmentId);

  const handleTap = () => {
    setSelectedTreatmentId(treatment.id);
    navigate('tratamientos-detail');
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
        {/* Fila superior: Icono + Enfermedad + Badge de estado */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className={`flex-shrink-0 size-9 rounded-lg flex items-center justify-center ${treatment.isActive ? 'bg-green-500/10' : 'bg-muted'}`}>
              <Pill className={`size-[18px] ${treatment.isActive ? 'text-green-500' : 'text-muted-foreground'}`} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground truncate">{treatment.disease}</p>
              <p className="text-[10px] text-muted-foreground truncate">{treatment.medication}</p>
            </div>
          </div>
          <Badge
            variant="secondary"
            className={`flex-shrink-0 text-[10px] px-1.5 py-0 h-5 font-medium rounded-md ${
              treatment.isActive
                ? 'bg-green-500/15 text-green-600 dark:text-green-400'
                : 'bg-muted text-muted-foreground'
            }`}
          >
            {treatment.isActive ? 'Activo' : 'Finalizado'}
          </Badge>
        </div>

        {/* Barra de progreso */}
        <div className="mt-2.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] text-muted-foreground">{treatment.dosage} · {treatment.frequency}</span>
            <span className="text-[10px] font-medium text-foreground">{treatment.progress}%</span>
          </div>
          <div className="h-1.5 bg-muted rounded-full overflow-hidden">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${treatment.progress}%` }}
              transition={{ duration: 0.8, ease: 'easeOut' }}
              className={`h-full rounded-full ${
                treatment.isActive
                  ? 'bg-gradient-to-r from-green-500 to-emerald-500'
                  : 'bg-muted-foreground/30'
              }`}
            />
          </div>
        </div>

        {/* Fechas y conteo de palomas */}
        <div className="mt-2.5 flex items-center justify-between">
          <div className="flex items-center gap-1">
            <Calendar className="size-3 text-muted-foreground" />
            <span className="text-[10px] text-muted-foreground">
              {formatDate(treatment.startDate)} — {formatDate(treatment.endDate)}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {treatment.isAllLoft ? (
              <>
                <Users className="size-3 text-orange-500" />
                <span className="text-[10px] text-orange-500 font-medium">Todo el palomar</span>
              </>
            ) : (
              <>
                <Bird className="size-3 text-muted-foreground" />
                <span className="text-[10px] text-muted-foreground">{treatment.pigeonCount} paloma{treatment.pigeonCount !== 1 ? 's' : ''}</span>
              </>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
