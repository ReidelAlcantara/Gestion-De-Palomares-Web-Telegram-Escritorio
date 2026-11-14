// ============================================
// TESTS: useSyncPlatformWebClass (fix 2026-11-14)
// ============================================
// Respaldo post-hidratación de la clase `platform-web`. El script
// anti-flash (layout.tsx) corre al final de la cadena
// beforeInteractive: si el CDN de telegram.org falla, Next aborta la
// cadena y la clase nunca se añade → layout de escritorio roto
// (contenido debajo del rail). Este hook replica la condición del
// script y sincroniza la clase al montar, en cualquier plataforma.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

// Clase del documentElement: jsdom real (no mock) — se limpia entre tests
const root = () => document.documentElement;

describe('useSyncPlatformWebClass', () => {
  beforeEach(() => {
    root().classList.remove('platform-web');
    vi.restoreAllMocks();
  });

  it('navegador plano (sin QvaPay/Telegram/Capacitor): añade platform-web', async () => {
    const { useSyncPlatformWebClass } = await import('@/components/hooks/usePlatformLayout');
    renderHook(() => useSyncPlatformWebClass());
    expect(root().classList.contains('platform-web')).toBe(true);
  });

  it('navegador con sesión JWT (PWA): también es platform-web', async () => {
    localStorage.setItem('palomagest-web-token', 'jwt-xyz');
    try {
      const { useSyncPlatformWebClass } = await import('@/components/hooks/usePlatformLayout');
      renderHook(() => useSyncPlatformWebClass());
      expect(root().classList.contains('platform-web')).toBe(true);
    } finally {
      localStorage.removeItem('palomagest-web-token');
    }
  });

  it('mini-app de Telegram (initData): SIN platform-web (drawer/barra acoplada)', async () => {
    (window as any).Telegram = {
      WebApp: { initData: 'user=%7B%22id%22%3A1%7D&hash=abc', ready: vi.fn() },
    };
    try {
      const { useSyncPlatformWebClass } = await import('@/components/hooks/usePlatformLayout');
      renderHook(() => useSyncPlatformWebClass());
      expect(root().classList.contains('platform-web')).toBe(false);
    } finally {
      delete (window as any).Telegram;
    }
  });

  it('mini-app de QvaPay (puente window.QvaPay): SIN platform-web', async () => {
    (window as any).QvaPay = { id: 'miniapp' };
    try {
      const { useSyncPlatformWebClass } = await import('@/components/hooks/usePlatformLayout');
      renderHook(() => useSyncPlatformWebClass());
      expect(root().classList.contains('platform-web')).toBe(false);
    } finally {
      delete (window as any).QvaPay;
    }
  });

  it('APK nativa (Capacitor): SIN platform-web', async () => {
    (window as any).Capacitor = { isNativePlatform: () => true };
    try {
      const { useSyncPlatformWebClass } = await import('@/components/hooks/usePlatformLayout');
      renderHook(() => useSyncPlatformWebClass());
      expect(root().classList.contains('platform-web')).toBe(false);
    } finally {
      delete (window as any).Capacitor;
    }
  });

  it('LIMPIA una clase platform-web corrupta en canal Telegram (estado del script cuando el CDN de telegram falló pero el anti-flash corrió con window.Telegram aún sin llenar)', async () => {
    // Escenario real del bug: el script anti-flash corrió ANTES de que
    // telegram-web-app.js cargara (o este falló) → añadió platform-web
    // por error. Al hidratar, el initData YA existe → el hook corrige.
    root().classList.add('platform-web');
    (window as any).Telegram = {
      WebApp: { initData: 'user=%7B%22id%22%3A2%7D&hash=def', ready: vi.fn() },
    };
    try {
      const { useSyncPlatformWebClass } = await import('@/components/hooks/usePlatformLayout');
      renderHook(() => useSyncPlatformWebClass());
      expect(root().classList.contains('platform-web')).toBe(false);
    } finally {
      delete (window as any).Telegram;
    }
  });
});
