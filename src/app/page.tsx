// ============================================
// PÁGINA PRINCIPAL - PalomaGest
// Única ruta visible (/) que renderiza el AppShell.
// Actúa como punto de entrada del SPA (Single Page Application)
// con ThemeProvider de next-themes para soporte de modo claro/oscuro.
//
// La navegación entre pantallas se maneja completamente
// en el cliente usando Zustand (no hay rutas de Next.js adicionales).
// ============================================
'use client';

import { AppShell } from '@/components/layout/AppShell';
import { ThemeProvider } from 'next-themes';
import { useTelegram } from '@/components/providers/TelegramProvider';

// ============================================
// DEBUG OVERLAY - Muestra datos de Telegram en pantalla
// TEMPORAL: Eliminar después de diagnosticar
// ============================================
function DebugOverlay() {
  const { user, initData, isReady, platform } = useTelegram();

  // Detectar window.Telegram directamente
  const hasWindowTelegram = typeof window !== 'undefined' && !!(window as any).Telegram;
  const hasWebApp = typeof window !== 'undefined' && !!(window as any).Telegram?.WebApp;
  const webAppInitData = typeof window !== 'undefined' ? (window as any).Telegram?.WebApp?.initData : 'N/A';
  const webAppInitDataUnsafe = typeof window !== 'undefined' ? (window as any).Telegram?.WebApp?.initDataUnsafe : 'N/A';
  const webAppPlatform = typeof window !== 'undefined' ? (window as any).Telegram?.WebApp?.platform : 'N/A';
  const currentUrl = typeof window !== 'undefined' ? window.location.href : 'N/A';
  const currentHash = typeof window !== 'undefined' ? window.location.hash : 'N/A';

  return (
    <div style={{
      position: 'fixed',
      bottom: 0,
      left: 0,
      right: 0,
      background: 'rgba(0,0,0,0.9)',
      color: '#0f0',
      fontSize: '10px',
      padding: '8px',
      zIndex: 99999,
      maxHeight: '40vh',
      overflow: 'auto',
      fontFamily: 'monospace',
      lineHeight: '1.4',
    }}>
      <div style={{ color: '#ff0', fontWeight: 'bold', marginBottom: 4 }}>🔍 DEBUG TELEGRAM</div>
      <div>isReady: {String(isReady)}</div>
      <div>platform: {platform}</div>
      <div>initData (provider): {initData ? `SÍ (${initData.length} chars)` : 'NO'}</div>
      <div>user (provider): {user ? `SÍ (id:${user.id})` : 'NO'}</div>
      <div>---</div>
      <div>window.Telegram: {String(hasWindowTelegram)}</div>
      <div>window.Telegram.WebApp: {String(hasWebApp)}</div>
      <div>WebApp.initData: {webAppInitData ? `SÍ (${String(webAppInitData).length} chars)` : String(webAppInitData)}</div>
      <div>WebApp.platform: {String(webAppPlatform)}</div>
      <div>WebApp.initDataUnsafe: {webAppInitDataUnsafe ? JSON.stringify(webAppInitDataUnsafe) : 'NO'}</div>
      <div>---</div>
      <div style={{ wordBreak: 'break-all' }}>URL: {currentUrl}</div>
      <div style={{ wordBreak: 'break-all' }}>Hash: {currentHash || '(vacío)'}</div>
    </div>
  );
}

export default function Home() {
  return (
    // ThemeProvider: gestiona el modo claro/oscuro con la clase CSS
    // - attribute="class": aplica la clase "dark" al <html>
    // - defaultTheme="system": detecta la preferencia del sistema operativo
    // - enableSystem: permite seguir la preferencia del sistema
    // - disableTransitionOnChange: evita flash al cambiar tema
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange={false}
    >
      <AppShell />
      <DebugOverlay />
    </ThemeProvider>
  );
}
