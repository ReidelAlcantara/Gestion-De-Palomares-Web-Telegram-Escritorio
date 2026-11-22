// ============================================
// TELEGRAM PROVIDER - PalomaGest
// Proveedor de contexto de Telegram WebApp
// Se encarga de:
// - Detectar si la app corre dentro de Telegram
// - Extraer datos del usuario via API nativa (window.Telegram.WebApp)
// - Expandir la app a pantalla completa
// - Proveer hook de useTelegramUser para acceder a datos
// ============================================
'use client';

import { createContext, useContext, useEffect, useSyncExternalStore, ReactNode } from 'react';

// ============================================
// Tipo de datos del usuario de Telegram
// ============================================
export interface TelegramUser {
  id: number;
  firstName: string;
  lastName?: string;
  username?: string;
  languageCode?: string;
  isPremium?: boolean;
  photoUrl?: string;
}

// ============================================
// Contexto de Telegram
// ============================================
interface TelegramContextType {
  user: TelegramUser | null;
  initData: string | null;
  isReady: boolean;
  platform: string;
}

const TelegramContext = createContext<TelegramContextType>({
  user: null,
  initData: null,
  isReady: false,
  platform: 'unknown',
});

// Estado por defecto (SSR): sin datos de Telegram
const SERVER_SNAPSHOT: TelegramContextType = {
  user: null,
  initData: null,
  isReady: false,
  platform: 'unknown',
};

// ============================================
// Snapshot del "store externo" window.Telegram
// ============================================
// Los datos de initData NO cambian sin recargar la página,
// así que se calcula UNA vez (lazy) y se cachea para devolver
// siempre la misma referencia — requisito de
// useSyncExternalStore.
// ============================================
let clientSnapshot: TelegramContextType | null = null;

function readTelegramSnapshot(): TelegramContextType {
  try {
    // Metodo 1: API nativa de Telegram (window.Telegram.WebApp)
    const tg = window.Telegram?.WebApp;

    if (tg && tg.initData) {
      const tgUser = tg.initDataUnsafe?.user;
      return {
        user: tgUser ? {
          id: tgUser.id,
          firstName: tgUser.first_name,
          lastName: tgUser.last_name,
          username: tgUser.username,
          languageCode: tgUser.language_code,
          isPremium: tgUser.is_premium,
          photoUrl: tgUser.photo_url,
        } : null,
        initData: tg.initData,
        isReady: true,
        platform: tg.platform || 'unknown',
      };
    }

    // Metodo 2: Buscar parametros en la URL (hash o search)
    const hashParams = new URLSearchParams(window.location.hash.replace('#', ''));
    const searchParams = new URLSearchParams(window.location.search);

    const tgWebAppData = hashParams.get('tgWebAppData') || searchParams.get('tgWebAppData');

    if (tgWebAppData) {
      return {
        user: null, // Parsear datos del usuario desde initData en el backend
        initData: tgWebAppData,
        isReady: true,
        platform:
          hashParams.get('tgWebAppPlatform') ||
          searchParams.get('tgWebAppPlatform') ||
          'unknown',
      };
    }

    // Sin Telegram: marcar como listo pero sin datos
    return {
      user: null,
      initData: null,
      isReady: true,
      platform: 'browser',
    };
  } catch (error) {
    console.error('[TelegramProvider] Error leyendo estado de Telegram:', error);
    return {
      user: null,
      initData: null,
      isReady: true,
      platform: 'unknown',
    };
  }
}

function getTelegramSnapshot(): TelegramContextType {
  if (clientSnapshot === null) {
    clientSnapshot = readTelegramSnapshot();
  }
  return clientSnapshot;
}

function getTelegramServerSnapshot(): TelegramContextType {
  return SERVER_SNAPSHOT;
}

// Subscribe: los datos de Telegram no emiten eventos de cambio
// durante la vida de la página (solo cambian al recargar, lo que
// remonta el provider), por lo que la suscripción es un no-op.
function subscribeTelegram(): () => void {
  return () => {};
}

// ============================================
// Hook para acceder al contexto de Telegram
// ============================================
export const useTelegram = () => useContext(TelegramContext);

// ============================================
// Hook específico para obtener datos del usuario
// ============================================
export const useTelegramUser = () => {
  const { user, isReady } = useTelegram();
  return { user, isReady };
};

// ============================================
// Declaración de tipos para window.Telegram
// ============================================
declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData: string;
        initDataUnsafe: {
          user?: {
            id: number;
            first_name: string;
            last_name?: string;
            username?: string;
            language_code?: string;
            is_premium?: boolean;
            photo_url?: string;
          };
          auth_date: number;
          hash: string;
        };
        platform?: string;
        expand: () => void;
        ready: () => void;
        setHeaderColor: (color: string) => void;
        setBackgroundColor: (color: string) => void;
        colorScheme: 'light' | 'dark';
        close: () => void;
        // Botón 2026-11-22 (exportar respaldo en Telegram): comparte un
        // File al chat activo. Opcional — solo existe en WebApp >= 8.0.
        shareFile?: (file: File, options?: { file_name?: string }) => void;
      };
    };
  }
}

// ============================================
// Componente Provider
// ============================================
interface TelegramProviderProps {
  children: ReactNode;
}

export function TelegramProvider({ children }: TelegramProviderProps) {
  // Lectura del store externo: sin setState-in-effect, sin riesgo
  // de mismatch de hidratación (React usa el snapshot del servidor
  // durante la hidratación y conmuta al real justo después).
  const state = useSyncExternalStore(
    subscribeTelegram,
    getTelegramSnapshot,
    getTelegramServerSnapshot
  );

  // Effect SOLO de efectos secundarios sobre el sistema externo
  // (API de Telegram): expandir, marcar listo y aplicar colores.
  useEffect(() => {
    try {
      const tg = window.Telegram?.WebApp;

      if (tg && tg.initData) {
        tg.expand();
        tg.ready();
        tg.setHeaderColor(tg.colorScheme === 'dark' ? '#0f172a' : '#ffffff');
        tg.setBackgroundColor(tg.colorScheme === 'dark' ? '#0f172a' : '#ffffff');
      }
    } catch (error) {
      console.error('[TelegramProvider] Error configurando WebApp:', error);
    }
  }, []);

  return (
    <TelegramContext.Provider value={state}>
      {children}
    </TelegramContext.Provider>
  );
}
