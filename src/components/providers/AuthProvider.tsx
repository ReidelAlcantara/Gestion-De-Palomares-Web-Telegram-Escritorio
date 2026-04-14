// ============================================
// AUTH PROVIDER - PalomaGest
// Proveedor de autenticación unificado multiplataforma.
// Envuelve la lógica de autenticación para:
// - Telegram: usa initData del TelegramProvider (automática)
// - Desktop/Mobile: usa JWT token almacenado en localStorage
// - Browser: sin autenticación (modo desarrollo)
//
// Expone un contexto con:
// - userId: ID interno del usuario
// - telegramId: ID de Telegram
// - isAuthenticated: si hay sesión válida
// - platform: plataforma actual
// - token: JWT token (desktop/mobile)
// - login/logout: funciones de sesión
// ============================================
'use client';

import { apiFetch } from '@/lib/api';
import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from 'react';
import { detectPlatform, type Platform } from '@/lib/platform';
import { useTelegram } from './TelegramProvider';

// ============================================
// Tipos del contexto de autenticación
// ============================================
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

// ============================================
// Hook para acceder al contexto de auth
// ============================================
export const useAuth = () => useContext(AuthContext);

// ============================================
// Clave de localStorage para el token desktop
// ============================================
const DESKTOP_TOKEN_KEY = 'palomagest-desktop-token';
const DESKTOP_USER_KEY = 'palomagest-desktop-user';

// ============================================
// Componente Provider
// ============================================
interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [platform, setPlatform] = useState<Platform>('browser');
  const telegram = useTelegram();

  // ============================================
  // Login: guardar sesión desktop
  // ============================================
  const login = useCallback((newToken: string, newUser: AuthUser) => {
    setToken(newToken);
    setUser(newUser);
    localStorage.setItem(DESKTOP_TOKEN_KEY, newToken);
    localStorage.setItem(DESKTOP_USER_KEY, JSON.stringify(newUser));
  }, []);

  // ============================================
  // Logout: limpiar sesión desktop
  // ============================================
  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    localStorage.removeItem(DESKTOP_TOKEN_KEY);
    localStorage.removeItem(DESKTOP_USER_KEY);
  }, []);

  // ============================================
  // Inicialización: detectar plataforma y restaurar sesión
  // ============================================
  useEffect(() => {
    const initAuth = async () => {
      const detectedPlatform = detectPlatform();
      setPlatform(detectedPlatform);

      if (detectedPlatform === 'telegram') {
        // En Telegram: la auth se maneja via TelegramProvider + API /api/auth/telegram
        // El usuario se autentica en el flujo de registro existente
        // Aquí solo marcamos como ready
        setIsLoading(false);
        return;
      }

      if (detectedPlatform === 'desktop' || detectedPlatform === 'mobile') {
        // En Desktop/Mobile: intentar restaurar sesión JWT
        const savedToken = localStorage.getItem(DESKTOP_TOKEN_KEY);
        const savedUser = localStorage.getItem(DESKTOP_USER_KEY);

        if (savedToken && savedUser) {
          try {
            // Validar token con el backend (apiFetch incluye el token automáticamente)
            const res = await apiFetch('/api/auth/desktop/session');

            if (res.ok) {
              const data = await res.json();
              setToken(savedToken);
              setUser(data.user);
            } else {
              // Token expirado o inválido
              logout();
            }
          } catch {
            // Sin conexión: usar datos locales como fallback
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

      // Browser: sin auth necesaria
      setIsLoading(false);
    };

    // Esperar a que TelegramProvider esté listo
    if (telegram.isReady) {
      initAuth();
    }
  }, [telegram.isReady, logout]);

  const isAuthenticated = platform === 'telegram'
    ? !!telegram.user // En Telegram: autenticado si hay usuario
    : !!token;        // En Desktop: autenticado si hay token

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
