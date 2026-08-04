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

  return (
    <motion.div
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.05 }}
      whileTap={{ scale: 0.98 }}
      onClick={handleTap}
      className={`relative glass-card group cursor-pointer overflow-hidden border-l-4 transition-all duration-300 ${
        treatment.isActive ? 'border-l-orange-500' : 'border-l-muted-foreground/30 opacity-70'
      }`}
    >
      <div className="p-4">
        {/* Cabecera: Info Médica */}
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-3 min-w-0">
             <div className={`size-10 rounded-xl flex items-center justify-center shrink-0 shadow-inner ${
               treatment.isActive ? 'bg-orange-500/10 text-orange-500' : 'bg-muted text-muted-foreground'
             }`}>
                <Pill className="size-5" />
             </div>
             <div className="min-w-0">
               <h3 className="text-sm font-black text-foreground truncate uppercase tracking-tight">
                 {treatment.disease}
               </h3>
               <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 tracking-wider">
                 {treatment.medication}
               </p>
             </div>
          </div>
          <Badge className={`border-none text-[8px] font-black uppercase tracking-widest h-5 ${
            treatment.isActive ? 'bg-orange-500/10 text-orange-500' : 'bg-muted text-muted-foreground'
          }`}>
             {treatment.isActive ? 'Activo' : 'Completado'}
          </Badge>
        </div>

        {/* Progreso del Tratamiento */}
        <div className="space-y-2 mb-4">
           <div className="flex items-center justify-between text-[9px] font-black uppercase tracking-widest">
              <span className="text-muted-foreground">{treatment.dosage} — {treatment.frequency}</span>
              <span className={treatment.isActive ? 'text-orange-500' : 'text-muted-foreground'}>{treatment.progress}%</span>
           </div>
           <div className="h-1.5 bg-muted rounded-full overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${treatment.progress}%` }}
                transition={{ duration: 1, ease: 'easeOut' as const, delay: index * 0.1 }}
                className={`h-full rounded-full ${
                  treatment.isActive ? 'bg-gradient-to-r from-orange-500 to-amber-500' : 'bg-muted-foreground/40'
                }`}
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
                   <div className="flex items-center gap-1 text-orange-500">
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
           
           <ChevronRight className="size-4 text-muted-foreground/20 group-hover:text-orange-500 transition-colors" />
        </div>
      </div>

      {/* BG Deco */}
      {treatment.isActive && (
        <div className="absolute -bottom-4 -left-4 size-24 bg-orange-500/5 rounded-full blur-3xl" />
      )}
    </motion.div>
  );
}
