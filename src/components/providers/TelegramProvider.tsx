// ============================================
// TELEGRAM PROVIDER - PalomaGest
// Proveedor de contexto de Telegram WebApp SDK
// Se encarga de:
// - Inicializar el SDK de Telegram
// - Extraer datos del usuario (initDataUnsafe)
// - Expandir la app a pantalla completa
// - Configurar el botón de retroceso
// - Proveer hook de useTelegramUser para acceder a datos
// ============================================
'use client';

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { init, retrieveLaunchParams } from '@telegram-apps/sdk-react';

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
    // Inicializar el SDK de Telegram
    try {
      console.log('[TelegramProvider] Iniciando SDK...');
      init();
      console.log('[TelegramProvider] SDK iniciado correctamente');
      
      // Obtener parámetros de lanzamiento
      let launchParams;
      try {
        launchParams = retrieveLaunchParams();
        console.log('[TelegramProvider] Launch params obtenidos:', launchParams);
      } catch (retrieveError) {
        console.error('[TelegramProvider] Error obteniendo launch params:', retrieveError);
        // Intentar obtener de URL manualmente como fallback
        const urlParams = new URLSearchParams(window.location.search);
        const tgWebAppData = urlParams.get('tgWebAppData');
        const tgWebAppPlatform = urlParams.get('tgWebAppPlatform') || 'unknown';
        
        console.log('[TelegramProvider] Fallback - URL params:', { tgWebAppData, tgWebAppPlatform });
        
        if (tgWebAppData) {
          launchParams = {
            initDataRaw: tgWebAppData,
            initData: { user: null }, // No podemos parsear sin el SDK
            platform: tgWebAppPlatform,
          };
        } else {
          throw retrieveError;
        }
      }
      
      // Extraer datos del usuario de initDataUnsafe
      const initDataRaw = launchParams.initDataRaw || null;
      const user = launchParams.initData?.user || null;
      const platform = (launchParams.platform || 'unknown') as string;

      console.log('[TelegramProvider] Estado final:', { initDataRaw: !!initDataRaw, user: !!user, platform });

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

      // Configurar la app para pantalla completa si está disponible
      if (typeof window !== 'undefined' && (window as any).Telegram?.WebApp) {
        const tg = (window as any).Telegram.WebApp;
        tg.expand();
        tg.ready();
        
        // Establecer color de header según el tema
        tg.setHeaderColor(tg.colorScheme === 'dark' ? '#0f172a' : '#ffffff');
        tg.setBackgroundColor(tg.colorScheme === 'dark' ? '#0f172a' : '#ffffff');
      }
    } catch (error) {
      console.error('Error inicializando Telegram SDK:', error);
      // Fallback: marcar como listo incluso si falla (para desarrollo local)
      setState(prev => ({ ...prev, isReady: true }));
    }
  }, []);

  return (
    <TelegramContext.Provider value={state}>
      {children}
    </TelegramContext.Provider>
  );
}
