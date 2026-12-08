// ============================================
// TARJETA DE TRATAMIENTO "STATIFY DESIGN" - PalomaGest
// Componente premium para la gestión sanitaria.
// ============================================
'use client';

import { motion } from 'framer-motion';
import { Pill, Calendar, Bird, Users, ChevronRight, Activity, Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/store/app-store';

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
  // V5 Fase C (P2-2): retirada del tratamiento — días del snapshot,
  // ventana ISO y estado HOY (offline: derivado del espejo con la MISMA
  // fórmula del servidor, ver adapters.ts).
  withdrawalDays?: number;
  withdrawalUntil?: string | null;
  inWithdrawal?: boolean;
  createdAt: string;
  progress: number;
  isActive: boolean;
  pigeonCount: number;
  pigeons: { id: string; name: string; color: string; sex: string; role: string }[];
}

interface TreatmentCardProps {
  treatment: TreatmentCardData;
  index?: number;
}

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

  // Color del tratamiento: amarillo neón si activo, esmeralda si completado
  const treatmentColor = treatment.isActive ? 'oklch(0.82 0.20 85)' : 'oklch(0.65 0.22 160)';

  return (
    <motion.div
      initial={{ opacity: 0, x: -10, y: 10 }}
      animate={{ opacity: 1, x: 0, y: 0 }}
      transition={{ delay: index * 0.05, type: 'spring' as const, stiffness: 100, damping: 15 }}
      whileTap={{ scale: 0.98 }}
      whileHover={{ y: -4 }}
      onClick={handleTap}
      className="relative glass-card-premium group cursor-pointer overflow-hidden holo-border"
    >
      <div className="p-4 relative z-10">
        {/* Cabecera: Info Médica */}
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-3 min-w-0">
             <div className="size-10 rounded-xl flex items-center justify-center shrink-0 shadow-inner"
               style={{
                 background: `${treatmentColor.replace(')', ' / 0.15)')}`,
                 boxShadow: `0 0 16px -4px ${treatmentColor.replace(')', ' / 0.5)')}`,
               }}
             >
                <Pill className="size-5" style={{ color: treatmentColor }} />
             </div>
             <div className="min-w-0">
               <h3 className="text-sm font-black text-foreground truncate uppercase tracking-tight group-hover:text-primary transition-colors duration-300">
                 {treatment.disease}
               </h3>
               <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 tracking-wider">
                 {treatment.medication}
               </p>
               {/* V5 Fase C (P2-2): chip de retirada activa — el ejemplar no
                   compite hasta la fecha; tap lleva al detalle con la ventana. */}
               {treatment.inWithdrawal && treatment.withdrawalUntil && (
                 <p className="text-[9px] font-black uppercase tracking-wider text-orange-600 dark:text-orange-400 mt-0.5">
                   ⛔ Retirada hasta {formatDate(treatment.withdrawalUntil)}
                 </p>
               )}
             </div>
          </div>
          <Badge className={`border-none text-[8px] font-black uppercase tracking-widest h-5 ${
            treatment.isActive ? '' : 'opacity-70'
          }`}
            style={{
              background: `${treatmentColor.replace(')', ' / 0.15)')}`,
              color: treatmentColor,
            }}
          >
             {treatment.isActive ? 'Activo' : 'Completado'}
          </Badge>
        </div>

        {/* Progreso del Tratamiento con barra neón */}
        <div className="space-y-2 mb-4">
           <div className="flex items-center justify-between text-[9px] font-black uppercase tracking-widest">
              <span className="text-muted-foreground">{treatment.dosage} — {treatment.frequency}</span>
              <span style={{ color: treatmentColor }}>{treatment.progress}%</span>
           </div>
           <div className="h-1.5 bg-muted/50 rounded-full overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${treatment.progress}%` }}
                transition={{ duration: 1, ease: 'easeOut' as const, delay: index * 0.1 }}
                className="h-full rounded-full"
                style={{
                  background: `linear-gradient(90deg, ${treatmentColor}, oklch(0.78 0.18 200))`,
                  boxShadow: `0 0 8px ${treatmentColor.replace(')', ' / 0.6)')}`,
                }}
              />
           </div>
        </div>

        {/* Footer: Meta & Calendario */}
        <div className="flex items-center justify-between pt-2 border-t border-border/20">
           <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5">
                 <Calendar className="size-3.5 text-muted-foreground/50" />
                 <span className="text-[10px] font-bold text-muted-foreground uppercase">
                    {formatDate(treatment.startDate)} - {formatDate(treatment.endDate)}
                 </span>
              </div>
              <div className="flex items-center gap-1.5">
                 {treatment.isAllLoft ? (
                   <div className="flex items-center gap-1" style={{ color: treatmentColor }}>
                     <Users className="size-3.5" />
                     <span className="text-[9px] font-black uppercase">Masivo</span>
                   </div>
                 ) : (
                   <div className="flex items-center gap-1 text-muted-foreground/70">
                     <Bird className="size-3.5" />
                     <span className="text-[9px] font-black uppercase">{treatment.pigeonCount}</span>
                   </div>
                 )}
              </div>
           </div>

           <ChevronRight className="size-4 text-muted-foreground/20 group-hover:translate-x-1 transition-all duration-300"
             style={{ '--hover-color': treatmentColor } as React.CSSProperties}
           />
        </div>
      </div>

      {/* Glow del color del tratamiento en hover */}
      <div className="absolute -bottom-4 -left-4 size-28 rounded-full blur-3xl opacity-30 group-hover:opacity-60 transition-opacity duration-500 pointer-events-none"
        style={{ background: `radial-gradient(circle, ${treatmentColor.replace(')', ' / 0.4)')}, transparent 70%)` }}
      />
    </motion.div>
  );
}
