// ============================================
// TELEGRAM SCRIPT LOADER - PalomaGest
// Carga el script de Telegram WebApp en todos los entornos.
// - Dentro de Telegram: habilita la Telegram WebApp API
// - Fuera de Telegram: no hace nada (no encontrará initData)
// ============================================
'use client';

import Script from 'next/script';

export function TelegramScript() {
  return (
    <Script
      src="https://telegram.org/js/telegram-web-app.js"
      strategy="beforeInteractive"
    />
  );
}
