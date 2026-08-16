// ============================================
// AUTH PROVIDER - PalomaGest
// Proveedor de autenticación unificado multiplataforma.
// - Telegram: usa initData del TelegramProvider (automática)
// - Web/PWA: usa JWT token almacenado en localStorage
// - Browser: sin autenticación (modo desarrollo)
// ============================================
'use client';

import { apiFetch, clearWebSession, WEB_USER_KEY } from '@/lib/api';
import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from 'react';
import { detectPlatform, type Platform } from '@/lib/platform';
import { useTelegram } from './TelegramProvider';

interface AuthUser {
  id: string;
  telegramId: string;
  username: string;
  loftName: string | null;
  loftPhoto: string | null;
  location: string | null;
  tipsCompleted: boolean;
}

interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  platform: Platform;
  token: string | null;
  login: (token: string, user: AuthUser) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isAuthenticated: false,
  isLoading: true,
  platform: 'browser',
  token: null,
  login: () => {},
  logout: () => {},
});

export const useAuth = () => useContext(AuthContext);

const WEB_TOKEN_KEY = 'palomagest-web-token';

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [platform, setPlatform] = useState<Platform>('browser');
  const telegram = useTelegram();

  const login = useCallback((newToken: string, newUser: AuthUser) => {
    setToken(newToken);
    setUser(newUser);
    localStorage.setItem(WEB_TOKEN_KEY, newToken);
    localStorage.setItem(WEB_USER_KEY, JSON.stringify(newUser));
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    clearWebSession();
  }, []);

  useEffect(() => {
    const initAuth = async () => {
      const detectedPlatform = detectPlatform();
      setPlatform(detectedPlatform);

      if (detectedPlatform === 'telegram') {
        setIsLoading(false);
        return;
      }

      if (detectedPlatform === 'web') {
        const savedToken = localStorage.getItem(WEB_TOKEN_KEY);
        const savedUser = localStorage.getItem(WEB_USER_KEY);

        if (savedToken && savedUser) {
          try {
            const res = await apiFetch('/api/auth/desktop/session');

            if (res.ok) {
              const data = await res.json();
              setToken(savedToken);
              setUser(data.user);
            } else {
              logout();
            }
          } catch {
            try {
              const parsedUser = JSON.parse(savedUser);
              setToken(savedToken);
              setUser(parsedUser);
            } catch {
              logout();
            }
          }
        }
        setIsLoading(false);
        return;
      }

      setIsLoading(false);
    };

    if (telegram.isReady) {
      initAuth();
    }
  }, [telegram.isReady, logout]);

  useEffect(() => {
    const handleUnauthorized = () => {
      logout();
    };
    window.addEventListener('palomagest-unauthorized', handleUnauthorized);
    return () => window.removeEventListener('palomagest-unauthorized', handleUnauthorized);
  }, [logout]);

  const isAuthenticated = platform === 'telegram'
    ? !!telegram.user
    : !!token;

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated,
      isLoading,
      platform,
      token,
      login,
      logout,
    }}>
      {children}
    </AuthContext.Provider>
  );
}
