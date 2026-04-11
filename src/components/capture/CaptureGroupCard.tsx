// ============================================
// TARJETA DE GRUPO DE CAPTURA - PalomaGest
// Componente que muestra un resumen de capturas agrupadas
// por la paloma captora.
//
// Muestra:
//   - Nombre y foto de la paloma captora
//   - Badge de rol con color semántico
//   - Contador de capturas totales
//   - Fecha de la última captura
//   - Indicador de flecha para navegar al detalle
// ============================================
'use client';

import { motion } from 'framer-motion';
import { Bird, ChevronRight, Calendar, Target } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { getRoleColor, conditionRoleGender } from '@/lib/age-calculator';

// ============================================
// Interfaz para los datos del grupo de capturas
// ============================================
interface CaptureGroupCardProps {
  // ID de la paloma captora
  pigeonId: string;
  // Nombre de la paloma captora
  pigeonName: string;
  // Foto de la paloma captora (opcional)
  pigeonPhoto?: string | null;
  // Rol de la paloma captora
  pigeonRole: string;
  // Sexo de la paloma captora (para acondicionar rol)
  pigeonSex: string;
  // Color de la paloma captora
  pigeonColor: string;
  // Número total de capturas
  captureCount: number;
  // Fecha de la última captura (ISO string o null)
  lastCaptureDate?: string | null;
  // Callback al hacer clic en la tarjeta
  onClick: () => void;
}

export function CaptureGroupCard({
  pigeonName,
  pigeonPhoto,
  pigeonRole,
  pigeonSex,
  pigeonColor,
  captureCount,
  lastCaptureDate,
  onClick,
}: CaptureGroupCardProps) {
  // Acondicionar el rol según el sexo
  const displayRole = conditionRoleGender(pigeonRole, pigeonSex);
  const roleLabel = displayRole === 'UNDEFINED' ? 'Sin Definir' : displayRole;

  // Formatear la fecha de última captura
  const formattedDate = lastCaptureDate
    ? new Date(lastCaptureDate).toLocaleDateString('es-ES', {
        day: 'numeric',
        month: 'short',
      })
    : null;

  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.98 }}
      onClick={onClick}
      className="w-full text-left glass-card rounded-xl p-4 flex items-center gap-3 transition-all hover:shadow-md active:shadow-sm"
    >
      {/* Foto o placeholder de la paloma captora */}
      <div className="relative flex-shrink-0">
        {pigeonPhoto ? (
          <img
            src={pigeonPhoto}
            alt={pigeonName}
            className="size-12 rounded-xl object-cover"
          />
        ) : (
          <div className="size-12 rounded-xl bg-gradient-to-br from-cyan-500/20 to-teal-500/20 flex items-center justify-center">
            <Bird className="size-6 text-cyan-500" />
          </div>
        )}
        {/* Badge de capturas superpuesto */}
        <div className="absolute -top-1.5 -right-1.5 size-5 rounded-full bg-cyan-500 text-white flex items-center justify-center">
          <Target className="size-3" />
        </div>
      </div>

      {/* Información principal */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span className="text-sm font-semibold text-foreground truncate">
            {pigeonName}
          </span>
        </div>
        <div className="flex items-center gap-2 mb-1">
          <Badge
            variant="secondary"
            className={`text-[10px] px-1.5 py-0 rounded-full border-0 ${getRoleColor(pigeonRole)}`}
          >
            {roleLabel}
          </Badge>
          <span className="text-xs text-muted-foreground">{pigeonColor}</span>
        </div>
        {/* Contador de capturas y fecha */}
        <div className="flex items-center gap-3">
          <span className="text-xs font-medium text-cyan-600 dark:text-cyan-400">
            {captureCount} captura{captureCount !== 1 ? 's' : ''}
          </span>
          {formattedDate && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Calendar className="size-3" />
              {formattedDate}
            </span>
          )}
        </div>
      </div>

      {/* Indicador de flecha */}
      <ChevronRight className="size-4 text-muted-foreground flex-shrink-0" />
    </motion.button>
  );
}
