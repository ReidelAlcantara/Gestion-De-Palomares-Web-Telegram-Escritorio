// ============================================
// TARJETA DE TRANSACCIÓN "STATIFY DESIGN" - PalomaGest
// Componente premium para la visualización financiera.
// ============================================
'use client';

import { motion } from 'framer-motion';
import {
  ArrowUpCircle,
  ArrowDownCircle,
  Bird,
  Package,
  Calendar,
  DollarSign,
  User,
  ArrowUpRight,
  ArrowDownLeft,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';

interface TransactionCardProps {
  type: string;
  itemType: string;
  itemName?: string;
  pigeonName?: string | null;
  articleName?: string | null;
  value: number;
  createdAt: string;
  articleCategory?: string | null;
  pigeon?: {
    id: string;
    name: string;
    color: string;
    photo: string | null;
    status: string;
  } | null;
  contact?: string | null;
  onClick?: () => void;
}

export function TransactionCard({
  type,
  itemType,
  itemName,
  pigeonName,
  articleName,
  value,
  createdAt,
  articleCategory,
  pigeon,
  contact,
  onClick,
}: TransactionCardProps) {
  const isSale = type === 'SALE';
  const isPigeon = itemType === 'PIGEON';

  // Resolver el nombre a mostrar: priorizar itemName, luego pigeonName o articleName
  const displayName = itemName || pigeonName || articleName || (isPigeon ? 'Paloma' : 'Artículo');

  const formattedDate = new Date(createdAt).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
  });

  const formattedValue = `$${value.toLocaleString('es-ES', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;

  return (
    <motion.div
      whileTap={onClick ? { scale: 0.98 } : undefined}
      onClick={onClick}
      className={`relative glass-card group p-4 flex items-center gap-4 transition-all duration-300 overflow-hidden ${
        onClick ? 'cursor-pointer hover:shadow-xl hover:shadow-emerald-500/5' : ''
      }`}
    >
      {/* Icono de Flujo con Gradiente */}
      <div className="shrink-0">
         <div className={`size-12 rounded-2xl flex items-center justify-center shadow-inner relative ${
           isSale ? 'bg-emerald-500/10 text-emerald-500' : 'bg-red-500/10 text-red-500'
         }`}>
            {isSale ? (
              <ArrowUpRight className="size-6 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            ) : (
              <ArrowDownLeft className="size-6 transition-transform group-hover:-translate-x-0.5 group-hover:translate-y-0.5" />
            )}
            <div className={`absolute inset-0 rounded-2xl opacity-10 blur-xl ${isSale ? 'bg-emerald-500' : 'bg-red-500'}`} />
         </div>
      </div>

      {/* Info Central */}
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center justify-between">
           <h3 className="text-sm font-black text-foreground truncate uppercase tracking-tight">
             {displayName}
           </h3>
           <span className={`text-sm font-black tracking-tighter ${isSale ? 'text-emerald-500' : 'text-red-500'}`}>
             {isSale ? '+' : '-'}{formattedValue}
           </span>
        </div>

        <div className="flex items-center gap-2">
           <Badge variant="secondary" className={`text-[9px] font-black uppercase tracking-widest px-1.5 h-4 border-none ${
             isSale ? 'bg-emerald-500/10 text-emerald-600' : 'bg-red-500/10 text-red-600'
           }`}>
             {isSale ? 'Ingreso' : 'Gasto'}
           </Badge>
           <span className="text-[9px] font-bold text-muted-foreground uppercase opacity-50 flex items-center gap-1">
              {isPigeon ? <Bird className="size-2.5" /> : <Package className="size-2.5" />}
              {articleCategory || (isPigeon ? 'Paloma' : 'Artículo')}
           </span>
        </div>

        <div className="flex items-center gap-4 pt-1.5 opacity-60">
           <div className="flex items-center gap-1.5 text-[10px] font-black text-muted-foreground uppercase tracking-widest">
              <Calendar className="size-3" />
              {formattedDate}
           </div>
           {contact && (
             <div className="flex items-center gap-1.5 text-[10px] font-black text-muted-foreground uppercase tracking-widest truncate">
                <User className="size-3" />
                {contact}
             </div>
           )}
        </div>
      </div>

      {/* BG Deco */}
      <div className={`absolute -bottom-4 -right-4 size-24 rounded-full blur-3xl opacity-5 transition-opacity ${
        isSale ? 'bg-emerald-500' : 'bg-red-500'
      }`} />
    </motion.div>
  );
}
