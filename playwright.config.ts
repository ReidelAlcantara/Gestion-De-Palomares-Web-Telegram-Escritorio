// ============================================
// CONFIGURACIÓN PLAYWRIGHT - E2E PalomaGest
// ============================================
// DOS proyectos independientes:
//
//  1. `smoke` — humo + regresión de seguridad HTTP contra la URL
//     pública (producción por defecto). Es el monitoreo diario
//     del CI (06:30 UTC) y la verificación post-deploy:
//
//       BASE_URL=https://gestiondepalomares.cu npx playwright test --project=smoke
//
//  2. `flows` (F7) — flujos completos de la app (login Google,
//     código QvaPay, puerta de licencia, pago, offline) contra un
//     servidor Next LOCAL con todas las APIs /api/* mockeadas desde
//     el navegador (tests/e2e/flows). Requiere `npm run dev`:
//
//       npm run test:e2e:flows
//
// Solo Chromium: el objetivo es validar despliegue, comportamiento
// HTTP y flujos funcionales, no compatibilidad cross-browser.
// ============================================
import { defineConfig } from '@playwright/test';

const baseURL = process.env.BASE_URL ?? 'https://gestiondepalomares.cu';
const flowsBaseURL = process.env.FLOWS_BASE_URL ?? 'http://localhost:3000';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  retries: 1, // 1 reintento: tolerancia a redeploys/caídas transitorias
  workers: 1, // secuencial: no queremos parecernos a un ataque
  reporter: [['list']],
  use: {
    // Timeout de red corto: detectar regresiones de latencia
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
    // User-Agent propio para identificar el tráfico de monitoreo
    extraHTTPHeaders: {
      'User-Agent': 'PalomaGest-E2E-Monitor/1.0',
    },
  },
  projects: [
    // ============================================
    // 1. HUMO — contra producción (monitoreo diario del CI)
    //    + DAST (B5, plan fase 4): el barrido dinámico de seguridad
    //    corre en el MISMO proyecto — junto al monitoreo diario y
    //    manual, no en cada PR (para no competir con el deploy).
    // ============================================
    {
      name: 'smoke',
      testMatch: /(smoke|dast)\.spec\.ts/,
      use: {
        baseURL,
        browserName: 'chromium',
        viewport: { width: 1280, height: 720 },
      },
    },
    // ============================================
    // 2. FLUJOS (F7) — contra servidor local con mocks.
    //    navigationTimeout ampliado: la primera compilación
    //    en caliente de `next dev` puede tardar.
    // ============================================
    {
      name: 'flows',
      testMatch: /.*\.flows\.spec\.ts/,
      use: {
        baseURL: flowsBaseURL,
        browserName: 'chromium',
        viewport: { width: 480, height: 900 }, // móvil: la app es mobile-first
        navigationTimeout: 60_000,
      },
    },
  ],
});
