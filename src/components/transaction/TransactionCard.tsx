// ============================================
// TARJETA DE TRANSACCIÓN - PalomaGest
// Componente que muestra una transacción de compra o venta.
//
// Muestra:
//   - Indicador de tipo (flecha arriba = venta, flecha abajo = compra)
//   - Nombre del ítem (paloma o artículo)
//   - Monto coloreado (verde = venta, rojo = compra)
//   - Fecha de la transacción
//   - Si es paloma: avatar pequeño y datos
//   - Badge de categoría
// ============================================
'use client';

import { motion } from 'framer-motion';
import {
  ArrowUpCircle,
  ArrowDownCircle,
  Bird,
  Package,
  Calendar,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';

// ============================================
// Interfaz para los datos de la transacción
// ============================================
interface TransactionCardProps {
  // Tipo de transacción: PURCHASE o SALE
  type: string;
  // Tipo de ítem: PIGEON o ARTICLE
  itemType: string;
  // Nombre del ítem (paloma o artículo)
  itemName: string;
  // Valor monetario
  value: number;
  // Fecha de creación (ISO string)
  createdAt: string;
  // Categoría del artículo (opcional)
  articleCategory?: string | null;
  // Datos de la paloma si aplica
  pigeon?: {
    id: string;
    name: string;
    color: string;
    photo: string | null;
    status: string;
  } | null;
  // Contacto (opcional)
  contact?: string | null;
  // Callback al hacer clic (opcional)
  onClick?: () => void;
}

export function TransactionCard({
  type,
  itemType,
  itemName,
  value,
  createdAt,
  articleCategory,
  pigeon,
  contact,
  onClick,
}: TransactionCardProps) {
  // Determinar si es compra o venta
  const isSale = type === 'SALE';
  const isPigeon = itemType === 'PIGEON';

  // Formatear la fecha
  const formattedDate = new Date(createdAt).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  // Formatear el valor monetario
  const formattedValue = `$${value.toLocaleString('es-ES', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;

  // Label de tipo de transacción
  const typeLabel = isSale ? 'Venta' : 'Compra';
  const categoryLabel = articleCategory || (isPigeon ? 'Paloma' : 'Artículo');

  return (
    <motion.div
      whileTap={onClick ? { scale: 0.98 } : undefined}
      onClick={onClick}
      className={`glass-card rounded-xl p-4 flex items-start gap-3 transition-all ${
        onClick ? 'cursor-pointer hover:shadow-md active:shadow-sm' : ''
      }`}
    >
      {/* Icono indicador de tipo */}
      <div className="flex-shrink-0 mt-0.5">
        {isSale ? (
          <ArrowUpCircle className="size-7 text-emerald-500" />
        ) : (
          <ArrowDownCircle className="size-7 text-red-500" />
        )}
      </div>

      {/* Información principal */}
      <div className="flex-1 min-w-0">
        {/* Nombre del ítem */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-foreground truncate">
              {itemName}
            </p>
            <div className="flex items-center gap-2 mt-0.5">
              <Badge
                variant="secondary"
                className={`text-[10px] px-1.5 py-0 rounded-full border-0 ${
                  isSale
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'bg-red-500/10 text-red-600 dark:text-red-400'
                }`}
              >
                {typeLabel}
              </Badge>
              <span className="text-[10px] text-muted-foreground">
                {isPigeon ? (
                  <span className="inline-flex items-center gap-0.5">
                    <Bird className="size-2.5" />
                    Paloma
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-0.5">
                    <Package className="size-2.5" />
                    {categoryLabel}
                  </span>
                )}
              </span>
            </div>
          </div>

          {/* Valor monetario */}
          <span
            className={`text-sm font-bold flex-shrink-0 ${
              isSale ? 'text-emerald-500' : 'text-red-500'
            }`}
          >
            {isSale ? '+' : '-'}{formattedValue}
          </span>
        </div>

        {/* Información adicional */}
        <div className="flex items-center gap-3 mt-2">
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Calendar className="size-3" />
            {formattedDate}
          </span>
          {contact && (
            <span className="text-xs text-muted-foreground truncate max-w-[120px]">
              {contact}
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );
}
