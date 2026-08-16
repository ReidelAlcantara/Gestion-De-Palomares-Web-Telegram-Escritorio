// ============================================
// TARJETA DE GRUPO DE CAPTURA "STATIFY DESIGN" - PalomaGest
// Componente premium para mostrar el rendimiento de captura por palomo.
// ============================================
'use client';

import { motion } from 'framer-motion';
import { Bird, ChevronRight, Calendar, Target, Trophy, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { getRoleColor, conditionRoleGender } from '@/lib/age-calculator';

interface CaptureGroupCardProps {
  pigeonId: string;
  pigeonName: string;
  pigeonPhoto?: string | null;
  pigeonRole: string;
  pigeonSex: string;
  pigeonColor: string;
  captureCount: number;
  lastCaptureDate?: string | null;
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
  const displayRole = conditionRoleGender(pigeonRole, pigeonSex);
  const roleLabel = displayRole === 'UNDEFINED' ? 'Sin Definir' : displayRole;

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
      whileHover={{ y: -2 }}
      onClick={onClick}
      className="w-full text-left glass-card p-4 flex items-center gap-4 transition-all hover:shadow-xl hover:shadow-cyan-500/5 relative overflow-hidden group border-r-4 border-r-cyan-500/20"
    >
      {/* Avatar Principal con Aro de Captura */}
      <div className="relative shrink-0">
        <div className="size-16 rounded-2xl bg-gradient-to-tr from-cyan-500/20 to-teal-500/20 p-1">
          <div className="size-full rounded-[14px] bg-background/40 backdrop-blur-sm overflow-hidden flex items-center justify-center border border-white/10">
            {pigeonPhoto ? (
              <img
                src={pigeonPhoto}
                alt={pigeonName}
                className="w-full h-full object-cover transition-transform group-hover:scale-110"
              />
            ) : (
              <Bird className="size-8 text-cyan-500/40" strokeWidth={1} />
            )}
          </div>
        </div>
        
        {/* Count Badge Premium */}
        <div className="absolute -top-1 -right-1 size-6 rounded-lg bg-cyan-600 text-white flex items-center justify-center shadow-lg border-2 border-background font-black text-[10px]">
           {captureCount}
        </div>
      </div>

      {/* Info Central */}
      <div className="flex-1 min-w-0 space-y-1.5">
        <div className="flex items-center justify-between">
           <h3 className="text-sm font-black text-foreground truncate uppercase tracking-tight">
             {pigeonName}
           </h3>
           <ChevronRight className="size-4 text-muted-foreground/30 group-hover:text-cyan-500 transition-colors" />
        </div>

        <div className="flex items-center gap-2">
          <Badge
            variant="secondary"
            className={`text-[9px] font-black uppercase tracking-widest px-1.5 h-4 border-none bg-cyan-500/10 text-cyan-500`}
          >
            <Zap className="size-2.5 mr-1" />
            {roleLabel}
          </Badge>
          <span className="text-[10px] font-bold text-muted-foreground uppercase opacity-50">{pigeonColor}</span>
        </div>

        <div className="flex items-center gap-4 pt-1">
           <div className="flex items-center gap-1.5">
              <Target className="size-3 text-cyan-500" />
              <span className="text-[10px] font-black text-foreground uppercase tracking-widest">
                {captureCount} Total
              </span>
           </div>
           {formattedDate && (
             <div className="flex items-center gap-1.5">
                <Calendar className="size-3 text-muted-foreground" />
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">
                  {formattedDate}
                </span>
             </div>
           )}
        </div>
      </div>

      {/* BG Deco */}
      <div className="absolute -bottom-4 -right-4 size-24 bg-cyan-500/5 rounded-full blur-3xl group-hover:bg-cyan-500/10 transition-colors" />
    </motion.button>
  );
}
