// ============================================
// HOOK: ELECCIÓN DE IDENTIDAD DE TELEGRAM (F6)
// ============================================
// useSyncExternalStore sobre la elección guardada en localStorage
// (src/lib/telegram-identity.ts):
//   - getServerSnapshot → null (SSR / hidratación sin mismatch)
//   - getSnapshot       → valor real en cliente
//   - subscribe         → TELEGRAM_IDENTITY_EVENT (disparado por
//     setTelegramIdentityChoice / clearTelegramIdentityChoice)
//
// Así los taps de «Continuar con Telegram» / «Entrar con QvaPay»
// re-renderizan AuthProvider/AccountScreen sin setState síncrono
// en effects (patrón de usePlatformLayout.ts).
// ============================================
'use client';

import { useSyncExternalStore } from 'react';
import { getTelegramIdentityChoice, TELEGRAM_IDENTITY_EVENT } from '@/lib/telegram-identity';

const subscribeIdentity = (onStoreChange: () => void) => {
  window.addEventListener(TELEGRAM_IDENTITY_EVENT, onStoreChange);
  return () => window.removeEventListener(TELEGRAM_IDENTITY_EVENT, onStoreChange);
};

/** Elección de identidad del canal Telegram, reactiva. */
export function useTelegramIdentityChoice() {
  return useSyncExternalStore(
    subscribeIdentity,
    () => getTelegramIdentityChoice(),
    () => null
  );
}
