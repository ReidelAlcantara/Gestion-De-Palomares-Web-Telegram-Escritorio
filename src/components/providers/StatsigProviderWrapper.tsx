'use client';

import { ReactNode } from 'react';

// ============================================
// StatsigProviderWrapper — DESACTIVADO
// ============================================
// Statsig estaba causando spam masivo de requests fallidos
// a assetsconfigcdn.org, featureassets.org, prodregistryv2.org
// (ERR_CONNECTION_TIMED_OUT) porque sus servidores no son
// accesibles desde Cuba / Telegram WebView.
//
// La app no usa feature flags de Statsig para nada funcional,
// así que se ha eliminado completamente el provider.
// Si en el futuro se necesita feature flagging, considerar
// alternativas que funcionen offline o usar variables de entorno.
// ============================================

interface Props {
  children: ReactNode;
}

export function StatsigProviderWrapper({ children }: Props) {
  return <>{children}</>;
}
