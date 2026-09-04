// ============================================
// CONFIGURACIÓN PLAYWRIGHT - E2E PalomaGest
// ============================================
// E2E de humo + regresión de seguridad contra la URL
// configurada (producción por defecto; local en desarrollo):
//
//   BASE_URL=https://gestiondepalomares.cu npm run test:e2e
//   BASE_URL=http://localhost:3000 npm run test:e2e
//
// Solo Chromium: el objetivo es validar despliegue y
// comportamiento HTTP, no compatibilidad cross-browser.
// ============================================
import { defineConfig } from '@playwright/test';

const baseURL = process.env.BASE_URL ?? 'https://gestiondepalomares.cu';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  retries: 1, // 1 reintento: tolerancia a redeploys/caídas transitorias
  workers: 1, // secuencial: no queremos parecernos a un ataque
  reporter: [['list']],
  use: {
    baseURL,
    // Timeout de red corto: detectar regresiones de latencia
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
    // User-Agent propio para identificar el tráfico de monitoreo
    extraHTTPHeaders: {
      'User-Agent': 'PalomaGest-E2E-Monitor/1.0',
    },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        viewport: { width: 1280, height: 720 },
      },
    },
  ],
});
