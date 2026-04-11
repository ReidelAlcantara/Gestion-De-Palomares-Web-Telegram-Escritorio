// ============================================
// TARJETA DE PALOMA - PalomaGest
// Componente de tarjeta glassmorphism que muestra la
// información resumida de una paloma en la grilla del
// módulo Mi Palomar.
//
// Características:
// - Diseño glassmorphism con backdrop-blur
// - Muestra: foto (o placeholder Bird), nombre, rol (con badge coloreado),
//   edad calculada, color de la paloma
// - Indicador de estado: activo (punto verde) / inactivo (punto rojo + tipo de baja)
// - Acondicionamiento de género en roles (Seductora/Seductor)
// - Framer Motion: whileTap (scale), hover (elevación)
// - Al tocar → navega al perfil de la paloma
// ============================================
'use client';

import { motion } from 'framer-motion';
import { Bird, Calendar, Palette } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/store/app-store';
import {
  conditionRoleGender,
  getRoleColor,
  getBajaTypeLabel,
  type AgeResult,
} from '@/lib/age-calculator';

// ============================================
// Interfaz de los datos de la paloma recibidos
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

// ============================================
// Props del componente PigeonCard
// ============================================
interface PigeonCardProps {
  // Datos de la paloma a mostrar
  pigeon: PigeonCardData;
  // Índice para animación escalonada (stagger)
  index?: number;
}

// ============================================
// Componente PigeonCard
// ============================================
export function PigeonCard({ pigeon, index = 0 }: PigeonCardProps) {
  // Obtener función de navegación del store
  const navigate = useAppStore((s) => s.navigate);
  const setSelectedPigeonId = useAppStore((s) => s.setSelectedPigeonId);

  // Determinar si la paloma está activa
  const isActive = pigeon.status === 'ACTIVE';

  // Condicionar el género del rol según el sexo
  const displayRole = conditionRoleGender(pigeon.role, pigeon.sex);

  // Obtener la clase de color para el badge del rol
  const roleColorClass = getRoleColor(displayRole);

  // Manejar toque en la tarjeta → navegar al perfil
  const handleTap = () => {
    setSelectedPigeonId(pigeon.id);
    navigate('mi-palomar-profile');
  };

  return (
    // Contenedor animado con stagger y efectos de toque
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        delay: index * 0.06,
        duration: 0.3,
        ease: 'easeOut',
      }}
      whileTap={{ scale: 0.97 }}
      whileHover={{
        y: -2,
        boxShadow: '0 8px 25px -5px rgba(0, 0, 0, 0.1)',
      }}
      onClick={handleTap}
      className={`
        glass-card overflow-hidden cursor-pointer transition-shadow
        ${!isActive ? 'opacity-70' : ''}
      `}
    >
      <div className="p-3">
        {/* Fila superior: Foto + Nombre + Badge de estado */}
        <div className="flex items-start gap-3">
          {/* Foto de la paloma o icono placeholder */}
          <div className={`
            flex-shrink-0 size-12 rounded-xl overflow-hidden
            bg-gradient-to-br from-primary/10 to-secondary/10
            flex items-center justify-center
          `}>
            {pigeon.photo ? (
              <img
                src={pigeon.photo}
                alt={pigeon.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <Bird className="size-6 text-primary/40" strokeWidth={1.5} />
            )}
          </div>

          {/* Información principal: nombre y badge de rol */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-foreground truncate">
                {pigeon.name}
              </h3>
              {/* Indicador de estado (punto verde/rojo) */}
              <span
                className={`
                  flex-shrink-0 size-2 rounded-full
                  ${isActive ? 'bg-success' : 'bg-destructive'}
                `}
              />
            </div>

            {/* Badge del rol con color condicionado */}
            <Badge
              variant="secondary"
              className={`mt-1 text-[10px] px-1.5 py-0 h-5 font-medium rounded-md ${roleColorClass}`}
            >
              {displayRole}
            </Badge>
          </div>
        </div>

        {/* Fila de detalles: color, edad, raza */}
        <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
          {/* Etiqueta de color */}
          <div className="flex items-center gap-1">
            <Palette className="size-3 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">{pigeon.color}</span>
          </div>

          {/* Etiqueta de edad (si tiene fecha de nacimiento) */}
          {pigeon.age && (
            <div className="flex items-center gap-1">
              <Calendar className="size-3 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">
                {pigeon.age.label}
              </span>
            </div>
          )}

          {/* Etiqueta de raza (si tiene) */}
          {pigeon.breed && (
            <span className="text-xs text-muted-foreground">
              {pigeon.breed}
            </span>
          )}
        </div>

        {/* Badge de baja (solo si está inactiva) */}
        {!isActive && pigeon.bajaType && (
          <div className="mt-2">
            <Badge variant="destructive" className="text-[10px] px-1.5 py-0 h-5 rounded-md">
              Baja: {getBajaTypeLabel(pigeon.bajaType)}
            </Badge>
          </div>
        )}
      </div>
    </motion.div>
  );
}
