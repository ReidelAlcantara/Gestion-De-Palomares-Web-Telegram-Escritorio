// ============================================
// BANNER DE DATOS CACHEADOS (Fase C4) - PalomaGest
// ============================================
// Aviso de antigüedad para las pestañas de datos GLOBALES (competiciones,
// rankings, mercado) cuando se muestran desde la caché de solo-lectura
// (sin red). La caché tiene TTL de 24 h (ver src/lib/sync/global-cache.ts).
// ============================================
'use client';

import { CloudOff } from 'lucide-react';
import { formatCacheAge } from '@/lib/sync/global-cache';

export function StaleDataBanner({ ageMs, className = '' }: { ageMs: number; className?: string }) {
  return (
    <div
      className={`flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 ${className}`}
      role="status"
    >
      <CloudOff className="size-3.5 text-amber-500 shrink-0" />
      <p className="text-[9px] font-black uppercase tracking-widest text-amber-500">
        Sin conexión · datos de {formatCacheAge(ageMs)}
      </p>
    </div>
  );
}
