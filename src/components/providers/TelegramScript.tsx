// ============================================
// TELEGRAM SCRIPT LOADER - PalomaGest
// Componente cliente que carga condicionalmente
// el script de Telegram WebApp solo cuando la app
// se ejecuta dentro de Telegram (no en Tauri desktop).
//
// Esto evita errores de carga y warning en consola
// cuando la app se ejecuta fuera de Telegram.
// ============================================
'use client';

import Script from 'next/script';
import { useEffect, useState } from 'react';

export function TelegramScript() {
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    // No cargar en Tauri (desktop/mobile)
    const isTauri = !!(window as any).__TAURI_INTERNALS__ || !!(window as any).__TAURI__;
    if (!isTauri) {
      // Cargar en Telegram y browser (para desarrollo)
      setShouldLoad(true);
    }
  }, []);

  if (!shouldLoad) return null;

  return (
    <Script
      src="https://telegram.org/js/telegram-web-app.js"
      strategy="beforeInteractive"
    />
  );
}
