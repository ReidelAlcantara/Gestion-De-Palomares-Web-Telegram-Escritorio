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

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';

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
  const [state, setState] = useState<TelegramContextType>({
    user: null,
    initData: null,
    isReady: false,
    platform: 'unknown',
  });

  useEffect(() => {
    try {
      console.log('[TelegramProvider] Detectando entorno Telegram...');
      console.log('[TelegramProvider] window.Telegram:', window.Telegram);
      console.log('[TelegramProvider] window.Telegram?.WebApp:', window.Telegram?.WebApp);
      console.log('[TelegramProvider] window.Telegram?.WebApp?.initData:', window.Telegram?.WebApp?.initData);

      // Metodo 1: API nativa de Telegram (window.Telegram.WebApp)
      const tg = window.Telegram?.WebApp;
      
      if (tg && tg.initData) {
        console.log('[TelegramProvider] API nativa detectada. initData:', tg.initData);
        console.log('[TelegramProvider] initDataUnsafe:', tg.initDataUnsafe);
        
        const tgUser = tg.initDataUnsafe?.user;
        const platform = tg.platform || 'unknown';

        setState({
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
          platform,
        });

        // Configurar la app
        tg.expand();
        tg.ready();
        tg.setHeaderColor(tg.colorScheme === 'dark' ? '#0f172a' : '#ffffff');
        tg.setBackgroundColor(tg.colorScheme === 'dark' ? '#0f172a' : '#ffffff');
        
        console.log('[TelegramProvider] Configuración completa. User:', !!tgUser, 'initData:', !!tg.initData);
        return;
      }

      // Metodo 2: Buscar parametros en la URL (hash o search)
      const hashParams = new URLSearchParams(window.location.hash.replace('#', ''));
      const searchParams = new URLSearchParams(window.location.search);
      
      let tgWebAppData = hashParams.get('tgWebAppData') || searchParams.get('tgWebAppData');
      const tgWebAppPlatform = hashParams.get('tgWebAppPlatform') || searchParams.get('tgWebAppPlatform') || 'unknown';
      
      console.log('[TelegramProvider] URL hash params:', Object.fromEntries(hashParams.entries()));
      console.log('[TelegramProvider] URL search params:', Object.fromEntries(searchParams.entries()));

      if (tgWebAppData) {
        console.log('[TelegramProvider] Datos encontrados en URL:', { tgWebAppPlatform });
        setState({
          user: null, // Parsear datos del usuario desde initData en el backend
          initData: tgWebAppData,
          isReady: true,
          platform: tgWebAppPlatform,
        });
        return;
      }

      // Metodo 3: Intentar SDK de @telegram-apps como ultimo recurso
      try {
        const { init, retrieveLaunchParams } = require('@telegram-apps/sdk-react');
        init();
        const launchParams = retrieveLaunchParams();
        const initDataRaw = launchParams.initDataRaw || null;
        const user = launchParams.initData?.user || null;
        const platform = (launchParams.platform || 'unknown') as string;

        console.log('[TelegramProvider] SDK detectado. User:', !!user);
        setState({
          user: user ? {
            id: user.id,
            firstName: user.firstName,
            lastName: user.lastName,
            username: user.username,
            languageCode: user.languageCode,
            isPremium: user.isPremium,
            photoUrl: user.photoUrl,
          } : null,
          initData: initDataRaw,
          isReady: true,
          platform,
        });
        return;
      } catch (sdkError) {
        console.warn('[TelegramProvider] SDK no disponible:', sdkError);
      }

      // Sin Telegram: marcar como listo pero sin datos
      console.warn('[TelegramProvider] No se detectó Telegram. App abierta fuera de Telegram.');
      setState({
        user: null,
        initData: null,
        isReady: true,
        platform: 'browser',
      });

    } catch (error) {
      console.error('[TelegramProvider] Error general:', error);
      setState({
        user: null,
        initData: null,
        isReady: true,
        platform: 'unknown',
      });
    }
  }, []);

  return (
    <TelegramContext.Provider value={state}>
      {children}
    </TelegramContext.Provider>
  );
}
