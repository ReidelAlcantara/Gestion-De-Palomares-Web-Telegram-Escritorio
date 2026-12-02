// ============================================
// TARJETA DE PALOMA "STATIFY DESIGN" - PalomaGest
// Componente de tarjeta premium con glassmorphism y micro-detalles.
// ============================================
'use client';

import { motion } from 'framer-motion';
import { Bird, Calendar, Palette, ChevronRight, Zap, Target, Heart } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/store/app-store';
import { optimizedImageUrl } from '@/lib/image-url';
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

  // Color de glow según el rol (aurora synthwave)
  const roleGlowColor = useMemo(() => {
    switch (pigeon.role) {
      case 'SEDUCTOR': return 'oklch(0.65 0.29 350)';   // magenta
      case 'REPRODUCTOR': return 'oklch(0.55 0.25 295)'; // violeta
      case 'CORREDOR': return 'oklch(0.82 0.20 85)';     // amarillo
      case 'CAPTURE': return 'oklch(0.78 0.18 200)';     // cian
      case 'CHICK': return 'oklch(0.65 0.22 160)';       // esmeralda
      default: return 'oklch(0.65 0.29 350)';            // magenta por defecto
    }
  }, [pigeon.role]);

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
        ${!isActive ? 'opacity-60 saturate-50' : 'holo-border'}
      `}
      style={isActive ? {
        // Glow sutil del color del rol que se intensifica en hover
        '--role-color': roleGlowColor,
      } as React.CSSProperties : undefined}
    >
      <div className="p-3.5 relative z-10">
        <div className="flex items-center gap-4">
          {/* Avatar Premium (v4.24.0): anillo iridiscente CÓNICO que gira el
              matiz alrededor del color del rol + sombra de profundidad
              teñida (siempre, no solo en hover — la tarjeta "respira"
              color de la era premium) */}
          <div className="relative shrink-0">
             <div className="size-16 rounded-2xl p-[2px] group-hover:scale-105 group-hover:rotate-3 transition-transform duration-300"
               style={{
                 background: `conic-gradient(from 210deg, ${roleGlowColor}, oklch(0.78 0.18 200), oklch(0.82 0.20 85), ${roleGlowColor})`,
                 boxShadow: `0 6px 18px -6px ${roleGlowColor.replace(')', ' / 0.5)')}, 0 2px 8px -2px rgb(0 0 0 / 0.28)`,
               }}
             >
               <div className="size-full rounded-[14px] bg-background/40 backdrop-blur-sm overflow-hidden flex items-center justify-center border border-white/10">
                 {pigeon.photo ? (
                   <img
                     // Sprint 2 (auditoría 2026-11-14): avatar de 64px →
                     // entrega Cloudinary f_auto/q_auto/w_200 en vez del
                     // original de 2-4 MB por foto
                     src={optimizedImageUrl(pigeon.photo, 200) ?? undefined}
                     alt={pigeon.name}
                     className="w-full h-full object-cover transition-transform group-hover:scale-110 duration-500"
                   />
                 ) : (
                   <Bird className="size-8 transition-colors duration-300" strokeWidth={1}
                     style={{ color: `${roleGlowColor.replace(')', ' / 0.6)')}` }}
                   />
                 )}
               </div>
             </div>
             {/* Status Badge flotante con glow */}
             <div className={`absolute -bottom-1 -right-1 size-4 rounded-full border-2 border-background flex items-center justify-center ${isActive ? 'bg-success' : 'bg-destructive'}`}
               style={isActive ? { boxShadow: `0 0 8px oklch(0.65 0.22 160 / 0.6)` } : undefined}
             >
               {isActive && <div className="size-1.5 bg-white rounded-full breathe" />}
             </div>
          </div>

          {/* Info Principal */}
          <div className="flex-1 min-w-0 space-y-1">
            {/* Nombre completo: hasta 2 líneas con el espacio SIEMPRE
                reservado (min-h de 2 líneas) — sin recortes tipo
                "CENIZO CO…" y con todas las tarjetas de la misma
                altura; el title muestra el nombre entero en hover
                para los casos extremos que excedan 2 líneas */}
            <div className="flex items-center justify-between gap-1">
              <h3
                title={pigeon.name}
                className="flex-1 min-w-0 text-sm font-black text-foreground tracking-tight uppercase leading-tight break-words line-clamp-2 min-h-[2.5em]
                  group-hover:text-transparent group-hover:bg-clip-text group-hover:bg-gradient-to-r group-hover:from-foreground group-hover:to-primary
                  transition-colors duration-300"
              >
                {pigeon.name}
              </h3>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground/30 group-hover:translate-x-1 group-hover:text-primary transition-all duration-300" />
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

            {/* Meta (v4.24.0): edad y color como chips píldora suaves —
                antes eran texto plano y se perdían en la tarjeta */}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
               {pigeon.age && (
                 <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-muted-foreground px-2 py-[3px] rounded-full bg-muted/50 border border-white/5">
                   <Calendar className="size-2.5" />
                   {pigeon.age.label}
                 </span>
               )}
               <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-muted-foreground px-2 py-[3px] rounded-full bg-muted/50 border border-white/5">
                 <Palette className="size-2.5" />
                 {pigeon.color}
               </span>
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

      {/* Tinte ambiental del rol (v4.24.0): siempre presente y sutil —
          la tarjeta tiene color propio incluso sin tocarla */}
      <div className="absolute inset-0 opacity-[0.06] pointer-events-none"
        style={{ background: `radial-gradient(120% 90% at 100% 0%, ${roleGlowColor}, transparent 60%)` }}
      />

      {/* Destello que barre la tarjeta en hover (v4.24.0): banda de luz
          diagonal que cruza de lado a lado — el gesto premium clásico */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute inset-y-0 left-0 w-1/2 -translate-x-full group-hover:translate-x-[400%] transition-transform duration-1000 ease-out bg-gradient-to-r from-transparent via-white/15 to-transparent skew-x-[-20deg]" />
      </div>

      {/* Glow del color del rol que aparece en hover */}
      <div className="absolute top-0 right-0 size-24 rounded-full blur-3xl opacity-0 group-hover:opacity-60 transition-opacity duration-500 pointer-events-none"
        style={{ background: `radial-gradient(circle, ${roleGlowColor.replace(')', ' / 0.4)')}, transparent 70%)` }}
      />
      {/* Línea inferior neón del color del rol — visible en reposo (un
          cuarto del ancho) y completa en hover */}
      <div className="absolute bottom-0 left-0 h-[2px] w-1/4 opacity-50 group-hover:w-full group-hover:opacity-100 transition-all duration-500"
        style={{
          background: `linear-gradient(90deg, ${roleGlowColor}, oklch(0.78 0.18 200))`,
          boxShadow: `0 0 8px ${roleGlowColor}`,
        }}
      />
    </motion.div>
  );
}

// React import needed for useMemo
import { useMemo } from 'react';
