import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

// ============================================
// CONFIGURACIÓN VITEST - PalomaGest
// ============================================
// - environment: jsdom para tests que usan APIs del navegador
// - setupFiles: setup de jest-dom matchers (.toBeInTheDocument, etc.)
// - alias @: mapea a src/ igual que tsconfig.json
// - css: false para evitar cargar PostCSS en tests (no necesitamos estilos)
// - coverage: reporte de cobertura con v8 provider
// - include: solo archivos .test.ts / .test.tsx en src/
//
// Nota: no usamos @vitejs/plugin-react porque los tests actuales son
// de lógica pura (lib/). Cuando agreguemos tests de componentes React,
// podemos agregar el plugin condicionalmente.
// ============================================
export default defineConfig({
  css: {
    postcss: { plugins: [] },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['node_modules', '.next', 'dist'],
    // v4.3.19 (auditoría 5ª verificación, §10): con el default de 5 s,
    // tratamientos-calendar-error.test.tsx (test de UI de v4.3.12) daba
    // timeout rojo intermitente bajo carga; con 10 s la suite es verde
    // de forma estable (559/559 verificado en dos auditorías externas).
    testTimeout: 10_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/lib/**', 'src/components/**'],
      exclude: ['src/components/ui/**', 'src/**/*.test.{ts,tsx}'],
    },
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
});
