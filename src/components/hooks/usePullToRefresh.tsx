// ============================================
// PULL TO REFRESH - PalomaGest
// ============================================
// Hook reutilizable para implementar pull-to-refresh
// en pantallas de listado. Funciona en móvil (touch).
//
// Uso:
//   const { pullDistance, isRefreshing, pullProps } = usePullToRefresh(async () => {
//     await fetchData();
//   });
// ============================================
'use client';

import { useState, useRef, useCallback, useEffect } from 'react';

const PULL_THRESHOLD = 80;
const MAX_PULL = 120;

export function usePullToRefresh(onRefresh: () => Promise<void>) {
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const startY = useRef(0);
  const isPulling = useRef(false);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (window.scrollY <= 0 && !isRefreshing) {
      startY.current = e.touches[0].clientY;
      isPulling.current = true;
    }
  }, [isRefreshing]);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (!isPulling.current || isRefreshing) return;
    const currentY = e.touches[0].clientY;
    const diff = currentY - startY.current;
    if (diff > 0 && window.scrollY <= 0) {
      const resisted = Math.min(MAX_PULL, diff * 0.5);
      setPullDistance(resisted);
      if (diff > 10) e.preventDefault();
    }
  }, [isRefreshing]);

  const handleTouchEnd = useCallback(async () => {
    if (!isPulling.current) return;
    isPulling.current = false;
    if (pullDistance >= PULL_THRESHOLD) {
      setIsRefreshing(true);
      setPullDistance(PULL_THRESHOLD);
      try { await onRefresh(); } catch (err) { console.error('Error en pull-to-refresh:', err); }
      finally { setIsRefreshing(false); setPullDistance(0); }
    } else {
      setPullDistance(0);
    }
  }, [pullDistance, onRefresh, isRefreshing]);

  useEffect(() => { return () => { isPulling.current = false; }; }, []);

  return { pullDistance, isRefreshing, pullProps: { onTouchStart: handleTouchStart, onTouchMove: handleTouchMove, onTouchEnd: handleTouchEnd } };
}

// ============================================
// Indicador visual de pull-to-refresh
// ============================================
export function PullIndicator({ distance, refreshing }: { distance: number; refreshing: boolean }) {
  if (distance === 0 && !refreshing) return null;
  const progress = Math.min(1, distance / PULL_THRESHOLD);
  const rotation = progress * 360;

  return (
    <div className="flex items-center justify-center overflow-hidden transition-all duration-200 ease-out" style={{ height: `${distance}px` }}>
      <div className="size-8 rounded-full flex items-center justify-center"
        style={{
          background: `oklch(0.18 0.03 280 / ${0.3 + progress * 0.5})`,
          boxShadow: `0 0 ${10 + progress * 15}px oklch(0.65 0.29 350 / ${progress * 0.4})`,
          transform: refreshing ? 'none' : `rotate(${rotation}deg) scale(${0.5 + progress * 0.5})`,
          transition: refreshing ? 'none' : 'transform 0.1s ease-out',
        }}
      >
        {refreshing ? (
          <div className="size-4 rounded-full border-2 border-transparent"
            style={{ borderTopColor: 'oklch(0.65 0.29 350)', borderRightColor: 'oklch(0.78 0.18 200)', animation: 'win11-spinner 0.8s linear infinite' }}
          />
        ) : (
          <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
            style={{ color: progress >= 1 ? 'oklch(0.65 0.22 160)' : 'oklch(0.78 0.18 200)' }}
          >
            <path d="M21 12a9 9 0 0 1-9 9 9 9 0 0 1-9-9 9 9 0 0 1 9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
            <path d="M21 3v5h-5" />
          </svg>
        )}
      </div>
    </div>
  );
}
