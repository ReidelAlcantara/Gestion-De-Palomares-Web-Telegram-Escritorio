// ============================================
// SETUP VITEST - PalomaGest
// Configuración global para todos los tests:
// - jest-dom matchers (.toBeInTheDocument, .toBeVisible, etc.)
// - polyfills de TextEncoder/TextDecoder para Node
// - limpiar mocks entre tests
// ============================================
import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { TextEncoder, TextDecoder } from 'util';

// Polyfills necesarios para jsdom + Next.js APIs
if (typeof globalThis.TextEncoder === 'undefined') {
  globalThis.TextEncoder = TextEncoder as any;
}
if (typeof globalThis.TextDecoder === 'undefined') {
  globalThis.TextDecoder = TextDecoder as any;
}

// ============================================
// Env vars requeridas en import-time por módulos cargados en tests
// (src/lib/auth.ts exige LICENSE_SECRET_SEED al importarse)
// ============================================
process.env.LICENSE_SECRET_SEED ??= 'test-secret-for-vitest-only';
process.env.TELEGRAM_BOT_TOKEN ??= 'test-bot-token-vitest-only';

// Limpiar mocks y restaurar spies entre tests
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
