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

// Limpiar mocks y restaurar spies entre tests
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
