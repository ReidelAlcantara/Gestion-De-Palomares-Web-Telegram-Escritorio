// ============================================
// SKELETON AURORA - PalomaGest
// ============================================
// Componentes de skeleton con efecto shimmer-premium aurora.
// Mantiene el layout exacto del contenido final para evitar
// saltos visuales (layout shift) durante la carga.
//
// Variantes:
// - SkeletonCard: tarjeta de paloma (avatar + texto + badges)
// - SkeletonList: lista de tarjetas
// - SkeletonStats: KPIs del dashboard
// - SkeletonDetail: pantalla de detalle con hero
// ============================================
'use client';

import { motion } from 'framer-motion';

// Skeleton base con shimmer aurora
function ShimmerBox({ className = '' }: { className?: string }) {
  return (
    <div
      className={`shimmer-premium rounded-xl ${className}`}
      style={{
        background: 'linear-gradient(90deg, oklch(0.22 0.02 280 / 0.6) 0%, oklch(0.30 0.04 295 / 0.8) 50%, oklch(0.22 0.02 280 / 0.6) 100%)',
        backgroundSize: '200% 100%',
        animation: 'shimmer-premium 1.8s ease-in-out infinite',
      }}
    />
  );
}

// Skeleton de tarjeta de paloma
export function SkeletonPigeonCard() {
  return (
    <div className="glass-card-premium p-3.5 rounded-2xl">
      <div className="flex items-center gap-4">
        <ShimmerBox className="size-16 rounded-2xl shrink-0" />
        <div className="flex-1 space-y-2">
          <ShimmerBox className="h-4 w-3/4" />
          <div className="flex gap-2">
            <ShimmerBox className="h-4 w-20 rounded-full" />
            <ShimmerBox className="h-4 w-16 rounded-full" />
          </div>
          <div className="flex gap-2">
            <ShimmerBox className="h-3 w-24" />
            <ShimmerBox className="h-3 w-20" />
          </div>
        </div>
      </div>
    </div>
  );
}

// Skeleton de lista de tarjetas
export function SkeletonList({ count = 4 }: { count?: number }) {
  return (
    <div className="responsive-grid">
      {Array.from({ length: count }).map((_, i) => (
        <motion.div
          key={i}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: i * 0.1 }}
        >
          <SkeletonPigeonCard />
        </motion.div>
      ))}
    </div>
  );
}

// Skeleton de KPIs del dashboard
export function SkeletonStats() {
  return (
    <div className="flex gap-3 px-5 sm:px-8 lg:px-12 overflow-x-auto no-scrollbar pb-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="flex-shrink-0 glass-card-premium p-4 min-w-[150px]">
          <ShimmerBox className="size-10 rounded-xl mb-3" />
          <ShimmerBox className="h-7 w-16 mb-2" />
          <ShimmerBox className="h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

// Skeleton de actividad reciente
export function SkeletonActivity() {
  return (
    <div className="glass-card-premium overflow-hidden">
      <div className="divide-y divide-border/20">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="p-4 flex items-center gap-4">
            <ShimmerBox className="size-10 rounded-xl shrink-0" />
            <div className="flex-1 space-y-2">
              <ShimmerBox className="h-3 w-3/4" />
              <ShimmerBox className="h-2 w-1/4" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Skeleton de pantalla de detalle (hero + content)
export function SkeletonDetail() {
  return (
    <div className="min-h-screen relative">
      <div className="absolute inset-0 aurora-bg opacity-30 pointer-events-none" />
      <div className="relative z-10">
        {/* Hero skeleton */}
        <div className="h-[280px] flex items-center justify-center">
          <ShimmerBox className="size-28 rounded-3xl" />
        </div>
        {/* Content skeleton */}
        <div className="px-5 sm:px-8 lg:px-12 space-y-4 mt-4">
          <ShimmerBox className="h-6 w-1/2" />
          <div className="grid grid-cols-2 gap-3">
            <ShimmerBox className="h-20 rounded-2xl" />
            <ShimmerBox className="h-20 rounded-2xl" />
          </div>
          <ShimmerBox className="h-32 rounded-2xl" />
          <ShimmerBox className="h-32 rounded-2xl" />
        </div>
      </div>
    </div>
  );
}
