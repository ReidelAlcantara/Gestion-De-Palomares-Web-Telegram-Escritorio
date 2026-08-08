// ============================================
// TARJETA DE PALOMA "STATIFY DESIGN" - PalomaGest
// Componente de tarjeta premium con glassmorphism y micro-detalles.
// ============================================
'use client';

import { motion } from 'framer-motion';
import { Bird, Calendar, Palette, ChevronRight, Zap, Target, Heart } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/store/app-store';
import {
  conditionRoleGender,
  getRoleColor,
  getBajaTypeLabel,
  type AgeResult,
} from '@/lib/age-calculator';

// ============================================
// Interfaz de los datos
// ============================================
export interface PigeonCardData {
  id: string;
  name: string;
  color: string;
  breed: string | null;
  sex: string;
  birthDate: string | null;
  role: string;
  photo: string | null;
  status: string;
  bajaType: string | null;
  bajaDate: string | null;
  age: AgeResult | null;
}

interface PigeonCardProps {
  pigeon: PigeonCardData;
  index?: number;
}

// ============================================
// Componente PigeonCard
// ============================================
export function PigeonCard({ pigeon, index = 0 }: PigeonCardProps) {
  const navigate = useAppStore((s) => s.navigate);
  const setSelectedPigeonId = useAppStore((s) => s.setSelectedPigeonId);

  const isActive = pigeon.status === 'ACTIVE';
  const displayRole = conditionRoleGender(pigeon.role, pigeon.sex);
  const roleColorClass = getRoleColor(displayRole);

  const handleTap = () => {
    setSelectedPigeonId(pigeon.id);
    navigate('mi-palomar-profile');
  };

  // Icono dinámico según el rol para el mini-badge
  const RoleIcon = useMemo(() => {
    if (pigeon.role === 'SEDUCTOR') return Zap;
    if (pigeon.role === 'REPRODUCTOR') return Heart;
    if (pigeon.role === 'CORREDOR') return Target;
    return Bird;
  }, [pigeon.role]);

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95, y: 20 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{
        delay: index * 0.04,
        type: 'spring' as const,
        stiffness: 100,
        damping: 15
      }}
      whileTap={{ scale: 0.96 }}
      whileHover={{ y: -4 }}
      onClick={handleTap}
      className={`
        relative glass-card-premium group cursor-pointer overflow-hidden
        ${!isActive ? 'opacity-60 saturate-50' : 'glow-border'}
      `}
    >
      <div className="p-3.5">
        <div className="flex items-center gap-4">
          {/* Avatar Premium con Gradiente de Borde */}
          <div className="relative shrink-0">
             <div className="size-16 rounded-2xl bg-gradient-to-tr from-primary/20 to-secondary/20 p-1 shadow-inner group-hover:scale-105 group-hover:rotate-3 transition-transform duration-300">
               <div className="size-full rounded-[14px] bg-background/40 backdrop-blur-sm overflow-hidden flex items-center justify-center border border-white/10">
                 {pigeon.photo ? (
                   <img
                     src={pigeon.photo}
                     alt={pigeon.name}
                     className="w-full h-full object-cover transition-transform group-hover:scale-110 duration-500"
                   />
                 ) : (
                   <Bird className="size-8 text-primary/40 group-hover:text-primary/60 transition-colors duration-300" strokeWidth={1} />
                 )}
               </div>
             </div>
             {/* Status Badge flotante */}
             <div className={`absolute -bottom-1 -right-1 size-4 rounded-full border-2 border-background flex items-center justify-center ${isActive ? 'bg-success' : 'bg-destructive'}`}>
               {isActive && <div className="size-1.5 bg-white rounded-full breathe" />}
             </div>
          </div>

          {/* Info Principal */}
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-foreground truncate tracking-tight uppercase group-hover:text-primary transition-colors duration-300">
                {pigeon.name}
              </h3>
              <ChevronRight className="size-4 text-muted-foreground/30 group-hover:translate-x-1 group-hover:text-primary transition-all duration-300" />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Badge
                variant="secondary"
                className={`text-[9px] font-black uppercase tracking-widest px-1.5 h-4 border-none ${roleColorClass}`}
              >
                <RoleIcon className="size-2.5 mr-1" />
                {displayRole}
              </Badge>
              {pigeon.sex && (
                <Badge variant="outline" className="text-[9px] font-black border-border/50 h-4 px-1.5 text-muted-foreground uppercase">
                  {pigeon.sex === 'MALE' ? '♂ Macho' : '♀ Hembra'}
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-2 pt-1">
               {pigeon.age && (
                 <div className="flex items-center gap-1 text-[10px] font-bold text-muted-foreground">
                   <Calendar className="size-3" />
                   {pigeon.age.label}
                 </div>
               )}
               <div className="flex items-center gap-1 text-[10px] font-bold text-muted-foreground">
                 <Palette className="size-3" />
                 {pigeon.color}
               </div>
            </div>
          </div>
        </div>

        {/* Detalles Inactivos (Baja) */}
        {!isActive && pigeon.bajaType && (
          <div className="mt-3 pt-2 border-t border-dashed border-border/30 flex items-center justify-between">
            <span className="text-[9px] font-black text-destructive uppercase tracking-widest">Estado: De Baja</span>
            <Badge variant="destructive" className="bg-destructive/10 text-destructive text-[9px] font-black h-4 px-1.5 border-none">
              {getBajaTypeLabel(pigeon.bajaType)}
            </Badge>
          </div>
        )}
      </div>

      {/* Efecto decorativo de fondo que aparece en hover */}
      <div className="absolute top-0 right-0 size-20 bg-primary/5 rounded-full blur-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
      {/* Línea inferior brillante en hover */}
      <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-0 group-hover:w-full h-[2px] bg-gradient-to-r from-primary to-secondary transition-all duration-500" />
    </motion.div>
  );
}

// React import needed for useMemo
import { useMemo } from 'react';
