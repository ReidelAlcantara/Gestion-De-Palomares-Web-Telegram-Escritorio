'use client';
// ============================================
// AVISO DE NUEVA VERSIÓN DEL SERVICE WORKER (Fase 3, ítem 7 — PG-30)
// ============================================
// Con skipWaiting+clientsClaim (lección W-4: "Actualizar Ahora" debe
// servir código NUEVO tras recargar), un SW nuevo que se instala en
// segundo plano RECLAMA las pestañas abiertas → controllerchange en la
// pestaña abierta. Esa pestaña sigue viva con su documento VIEJO:
//
//   - PG-30 pide "notificación al usuario" para la actualización:
//     este hook SOLO AVISA (toast no bloqueante con acción "Recargar").
//     La recarga es decisión del usuario; la pestaña nunca se tumba
//     sola.
//   - Si el usuario navega y un chunk renombrado ya no existe, el
//     ScreenErrorBoundary lo contiene y ofrece la recarga segura.
//
// Supresión del PRIMER claim: si la pestaña nació SIN controller (primera
// visita), el claim inicial del SW no es "una actualización" — el
// documento ya fue servido por la versión que llega. Si la pestaña YA
// nació controlada (visita de retorno), cualquier controllerchange ES
// una actualización en vivo.
// ============================================
import { useEffect } from 'react';
import { toast } from 'sonner';
import { isQvaPayMiniApp } from '@/lib/platform';

/** Mensaje del aviso (exportado para los tests). */
export const SW_UPDATE_TOAST_MESSAGE = 'Nueva versión disponible';

/**
 * Muestra un aviso no bloqueante ("Recargar") cuando un SW nuevo toma
 * el control con la pestaña abierta. Sin auto-recarga: el usuario
 * decide cuándo (PG-30: "notificación al usuario").
 */
export function useSwUpdateToast(): void {
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    // F2-fix (2026-11-11, misma directriz que UpdateDialog): nada de
    // overlays automáticos dentro de la mini-app de QvaPay
    if (isQvaPayMiniApp()) return;

    const sw = navigator.serviceWorker;
    // La pestaña nació sin controller → el primer controllerchange es
    // el claim inicial, no una actualización: se calla una sola vez
    let skipFirstClaim = !sw.controller;
    let shown = false;

    const onControllerChange = () => {
      if (skipFirstClaim) {
        skipFirstClaim = false;
        return;
      }
      if (shown) return;
      shown = true;
      toast(SW_UPDATE_TOAST_MESSAGE, {
        description: 'La app se actualizó en segundo plano. Recarga para usar la versión nueva.',
        action: { label: 'Recargar', onClick: () => window.location.reload() },
        // 2 min: tiempo de sobra para verlo, sin tostar eternamente
        duration: 120_000,
      });
    };

    sw.addEventListener('controllerchange', onControllerChange);
    return () => sw.removeEventListener('controllerchange', onControllerChange);
  }, []);
}
