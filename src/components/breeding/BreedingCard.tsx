// ============================================
// TARJETA DE REPRODUCCIÓN "STATIFY DESIGN" - PalomaGest
// Componente premium para mostrar la gestión de cría.
// ============================================
'use client';

import { motion } from 'framer-motion';
import { Heart, Egg, Baby, Users, AlertTriangle, ChevronRight, Calendar } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/store/app-store';

// ============================================
// Interfaz de datos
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

interface BreedingCardProps {
  breeding: BreedingCardData;
  index?: number;
}

// ============================================
// Estilos de Estado Premium
// ============================================
const STATE_CONFIG: Record<string, { color: string; label: string; icon: any }> = {
  CROSS_REGISTERED: { color: 'text-blue-500 bg-blue-500/10', label: 'Cruce', icon: Heart },
  EGGS_LAID: { color: 'text-amber-500 bg-amber-500/10', label: 'Con Huevos', icon: Egg },
  INCUBATING: { color: 'text-purple-500 bg-purple-500/10', label: 'Incubando', icon: Calendar },
  CHICKS_BORN: { color: 'text-green-500 bg-green-500/10', label: 'Nacimientos', icon: Baby },
  COMPLETED: { color: 'text-emerald-500 bg-emerald-500/10', label: 'Finalizado', icon: Users },
  FAILED: { color: 'text-red-500 bg-red-500/10', label: 'Fallida', icon: AlertTriangle },
};

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}

export function BreedingCard({ breeding, index = 0 }: BreedingCardProps) {
  const navigate = useAppStore((s) => s.navigate);
  const setSelectedBreedingId = useAppStore((s) => s.setSelectedBreedingId);

  const config = STATE_CONFIG[breeding.state] || STATE_CONFIG.CROSS_REGISTERED;

  const handleTap = () => {
    setSelectedBreedingId(breeding.id);
    navigate('reproduccion-detail');
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: -10, y: 10 }}
      animate={{ opacity: 1, x: 0, y: 0 }}
      transition={{ delay: index * 0.05, type: 'spring' as const, stiffness: 100, damping: 15 }}
      whileTap={{ scale: 0.98 }}
      whileHover={{ y: -4 }}
      onClick={handleTap}
      className="relative glass-card-premium group cursor-pointer overflow-hidden border-l-4 glow-border"
      style={{ borderLeftColor: `rgb(var(--primary-rgb) / ${breeding.state === 'FAILED' ? '0.5' : '1'})` }}
    >
      <div className="p-4">
        {/* Cabecera: Pareja */}
        <div className="flex items-start gap-4 mb-4">
           {/* Iconos de Sexo - Separados y con diseño premium */}
           <div className="flex gap-2 shrink-0 pt-1">
              <div className="size-8 rounded-full border border-blue-500/20 bg-blue-500/5 flex items-center justify-center text-blue-500 font-black text-[10px] shadow-sm group-hover:scale-110 group-hover:border-blue-500/40 transition-all duration-300">♂</div>
              <div className="size-8 rounded-full border border-pink-500/20 bg-pink-500/5 flex items-center justify-center text-pink-500 font-black text-[10px] shadow-sm group-hover:scale-110 group-hover:border-pink-500/40 transition-all duration-300">♀</div>
           </div>

           {/* Info Pareja */}
           <div className="min-w-0 flex-1">
              <h3 className="text-sm font-black text-foreground truncate uppercase tracking-tight mb-1 group-hover:text-primary transition-colors duration-300">
                 {breeding.male.name} <span className="text-muted-foreground/30">×</span> {breeding.female.name}
              </h3>
              <div className="flex items-center gap-2">
                 <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 truncate">Linaje en proceso</p>
                 <Badge className={`border-none text-[8px] font-black uppercase tracking-widest h-4 px-1.5 shrink-0 whitespace-nowrap ${config.color}`}>
                    <config.icon className="size-2.5 mr-1" />
                    {config.label}
                 </Badge>
              </div>
           </div>
        </div>

        {/* Timeline Visual de Huevos */}
        {(breeding.firstEggDate || breeding.secondEggDate) && (
          <div className="flex gap-2 mb-4">
             {breeding.firstEggDate && (
               <div className="flex-1 p-2 rounded-xl bg-amber-500/5 border border-amber-500/10 flex items-center gap-2 group-hover:bg-amber-500/10 transition-colors duration-300">
                 <Egg className="size-3 text-amber-500" />
                 <span className="text-[10px] font-bold text-amber-600/70 uppercase">1º: {formatDate(breeding.firstEggDate)}</span>
               </div>
             )}
             {breeding.secondEggDate && (
               <div className="flex-1 p-2 rounded-xl bg-amber-500/5 border border-amber-500/10 flex items-center gap-2 group-hover:bg-amber-500/10 transition-colors duration-300">
                 <Egg className="size-3 text-amber-500" />
                 <span className="text-[10px] font-bold text-amber-600/70 uppercase">2º: {formatDate(breeding.secondEggDate)}</span>
               </div>
             )}
          </div>
        )}

        {/* Footer: Stats & Meta */}
        <div className="flex items-center justify-between pt-2 border-t border-border/20">
           <div className="flex items-center gap-4">
              {breeding.chickCount > 0 && (
                <div className="flex items-center gap-1.5">
                  <Baby className="size-3.5 text-success" />
                  <span className="text-xs font-black text-foreground">{breeding.chickCount}</span>
                  <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest">Nacidos</span>
                </div>
              )}
              {breeding.expectedHatchDate && breeding.state === 'INCUBATING' && (
                <div className="flex items-center gap-1.5">
                  <Calendar className="size-3.5 text-primary breathe" />
                  <span className="text-[9px] font-black text-primary uppercase tracking-widest italic">Nace: {formatDate(breeding.expectedHatchDate)}</span>
                </div>
              )}
           </div>

           {breeding.useFosters && (
             <Badge variant="outline" className="text-[8px] font-black uppercase tracking-tighter border-violet-500/30 text-violet-500 px-1.5 h-4">
               Con Nodrizas
             </Badge>
           )}

           <ChevronRight className="size-4 text-muted-foreground/20 group-hover:text-primary group-hover:translate-x-1 transition-all duration-300" />
        </div>
      </div>

      {/* Barra de progreso del estado (visual del flujo de reproducción) */}
      <div className="absolute bottom-0 left-0 h-[2px] bg-gradient-to-r from-primary/50 to-secondary/50 transition-all duration-500"
        style={{
          width: `${
            breeding.state === 'CROSS_REGISTERED' ? '20%' :
            breeding.state === 'EGGS_LAID' ? '40%' :
            breeding.state === 'INCUBATING' ? '60%' :
            breeding.state === 'CHICKS_BORN' ? '80%' :
            breeding.state === 'COMPLETED' ? '100%' :
            '0%'
          }`
        }}
      />
    </motion.div>
  );
}
