'use client';

import { ReactNode } from 'react';
import { StatsigProvider } from '@statsig/react-bindings';
import { useAuth } from './AuthProvider';

interface Props {
  children: ReactNode;
}

export function StatsigProviderWrapper({ children }: Props) {
  const { user, isAuthenticated, platform } = useAuth();
  
  // Construimos el objeto de usuario para Statsig basado en el estado de autenticación
  const statsigUser = {
    userID: isAuthenticated && user?.id ? user.id : 'anonymous',
    customIDs: {
      telegramId: isAuthenticated && user?.telegramId ? String(user.telegramId) : 'anonymous',
    },
    custom: {
      platform,
      username: isAuthenticated && user?.username ? user.username : 'anonymous',
    }
  };

  const clientKey = process.env.NEXT_PUBLIC_STATSIG_CLIENT_KEY || '';

  if (!clientKey) {
    // Si no hay key configurada, simplemente renderizamos los hijos para no romper la app
    console.warn('Falta NEXT_PUBLIC_STATSIG_CLIENT_KEY en las variables de entorno.');
    return <>{children}</>;
  }

  return (
    <StatsigProvider 
      sdkKey={clientKey} 
      user={statsigUser}
      waitForInitialization={false}
    >
      {children}
    </StatsigProvider>
  );
}
