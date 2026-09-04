// ============================================
// TESTS - rate-limit.ts
// Cubre:
// - checkRateLimit(): comportamiento del limitador genérico
// - checkAuthSetupRateLimit(): límite de 5/hora por IP
// - checkRequestCodeRateLimit(): límite de 3/10min por telegramId
// - checkVerifyCodeRateLimit(): límite de 8/10min por telegramId (anti fuerza bruta)
// - checkLicenseValidateRateLimit(): límite de 10/15min por userId
// - checkUploadRateLimit(): límite de 30/10min por userId
// - getClientIP(): extracción de IP de headers
// ============================================
import { describe, it, expect, beforeEach } from 'vitest';
import {
  checkRateLimit,
  checkAuthSetupRateLimit,
  checkRequestCodeRateLimit,
  checkVerifyCodeRateLimit,
  checkLicenseValidateRateLimit,
  checkUploadRateLimit,
  getClientIP,
} from '@/lib/rate-limit';

describe('checkRateLimit', () => {
  it('debe permitir la primera request', () => {
    const result = checkRateLimit('test-key-1', 5, 60000);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(4);
  });

  it('debe decrementar el contador en cada request', () => {
    const key = 'test-key-2';
    checkRateLimit(key, 3, 60000);
    checkRateLimit(key, 3, 60000);
    const result = checkRateLimit(key, 3, 60000);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(0);
  });

  it('debe bloquear cuando se excede el límite', () => {
    const key = 'test-key-3';
    for (let i = 0; i < 5; i++) {
      checkRateLimit(key, 5, 60000);
    }
    const result = checkRateLimit(key, 5, 60000);
    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
    expect(result.retryAfter).toBeGreaterThan(0);
  });

  it('debe manejar claves independientes', () => {
    checkRateLimit('key-a', 1, 60000);
    const blockedA = checkRateLimit('key-a', 1, 60000);
    const allowedB = checkRateLimit('key-b', 1, 60000);

    expect(blockedA.allowed).toBe(false);
    expect(allowedB.allowed).toBe(true);
  });
});

describe('checkAuthSetupRateLimit', () => {
  it('debe permitir hasta 5 requests por IP', () => {
    for (let i = 0; i < 5; i++) {
      const result = checkAuthSetupRateLimit('192.168.1.100');
      expect(result.allowed).toBe(true);
    }
  });

  it('debe bloquear la 6ª request', () => {
    const ip = '192.168.1.101';
    for (let i = 0; i < 5; i++) {
      checkAuthSetupRateLimit(ip);
    }
    const result = checkAuthSetupRateLimit(ip);
    expect(result.allowed).toBe(false);
    expect(result.retryAfter).toBeGreaterThan(0);
  });

  it('debe aislar por IP', () => {
    for (let i = 0; i < 5; i++) {
      checkAuthSetupRateLimit('10.0.0.1');
    }
    const blocked = checkAuthSetupRateLimit('10.0.0.1');
    const allowed = checkAuthSetupRateLimit('10.0.0.2');

    expect(blocked.allowed).toBe(false);
    expect(allowed.allowed).toBe(true);
  });
});

describe('checkRequestCodeRateLimit', () => {
  it('debe permitir hasta 3 códigos por telegramId', () => {
    for (let i = 0; i < 3; i++) {
      const result = checkRequestCodeRateLimit('123456789');
      expect(result.allowed).toBe(true);
    }
  });

  it('debe bloquear la 4ª request', () => {
    const telegramId = '987654321';
    for (let i = 0; i < 3; i++) {
      checkRequestCodeRateLimit(telegramId);
    }
    const result = checkRequestCodeRateLimit(telegramId);
    expect(result.allowed).toBe(false);
  });

  it('debe aislar por telegramId', () => {
    for (let i = 0; i < 3; i++) {
      checkRequestCodeRateLimit('111111111');
    }
    const blocked = checkRequestCodeRateLimit('111111111');
    const allowed = checkRequestCodeRateLimit('222222222');

    expect(blocked.allowed).toBe(false);
    expect(allowed.allowed).toBe(true);
  });
});

describe('checkVerifyCodeRateLimit', () => {
  it('debe permitir hasta 8 intentos por telegramId', () => {
    for (let i = 0; i < 8; i++) {
      const result = checkVerifyCodeRateLimit('555000111');
      expect(result.allowed).toBe(true);
    }
  });

  it('debe bloquear el 9º intento (anti fuerza bruta)', () => {
    const telegramId = '555000222';
    for (let i = 0; i < 8; i++) {
      checkVerifyCodeRateLimit(telegramId);
    }
    const result = checkVerifyCodeRateLimit(telegramId);
    expect(result.allowed).toBe(false);
    expect(result.retryAfter).toBeGreaterThan(0);
  });

  it('debe aislar por telegramId', () => {
    for (let i = 0; i < 8; i++) {
      checkVerifyCodeRateLimit('555000333');
    }
    const blocked = checkVerifyCodeRateLimit('555000333');
    const allowed = checkVerifyCodeRateLimit('555000444');

    expect(blocked.allowed).toBe(false);
    expect(allowed.allowed).toBe(true);
  });
});

describe('checkLicenseValidateRateLimit', () => {
  it('debe permitir hasta 10 intentos por userId', () => {
    for (let i = 0; i < 10; i++) {
      const result = checkLicenseValidateRateLimit('user-test-1');
      expect(result.allowed).toBe(true);
    }
  });

  it('debe bloquear el 11º intento', () => {
    const userId = 'user-test-2';
    for (let i = 0; i < 10; i++) {
      checkLicenseValidateRateLimit(userId);
    }
    const result = checkLicenseValidateRateLimit(userId);
    expect(result.allowed).toBe(false);
    expect(result.retryAfter).toBeGreaterThan(0);
  });

  it('debe aislar por userId', () => {
    for (let i = 0; i < 10; i++) {
      checkLicenseValidateRateLimit('user-test-3');
    }
    const blocked = checkLicenseValidateRateLimit('user-test-3');
    const allowed = checkLicenseValidateRateLimit('user-test-4');

    expect(blocked.allowed).toBe(false);
    expect(allowed.allowed).toBe(true);
  });
});

describe('checkUploadRateLimit', () => {
  it('debe permitir hasta 30 subidas por userId', () => {
    for (let i = 0; i < 30; i++) {
      const result = checkUploadRateLimit('user-upload-1');
      expect(result.allowed).toBe(true);
    }
  });

  it('debe bloquear la 31ª subida', () => {
    const userId = 'user-upload-2';
    for (let i = 0; i < 30; i++) {
      checkUploadRateLimit(userId);
    }
    const result = checkUploadRateLimit(userId);
    expect(result.allowed).toBe(false);
  });
});

describe('getClientIP', () => {
  it('debe extraer la ÚLTIMA IP de X-Forwarded-For (la que añade el proxy de confianza)', () => {
    // Fase 2: las primeras entradas pueden venir falsificadas por
    // el cliente; Vercel AÑADE la IP real al final de la lista
    const request = new Request('https://example.com', {
      headers: {
        'x-forwarded-for': '203.0.113.1, 70.41.3.18',
      },
    });
    expect(getClientIP(request)).toBe('70.41.3.18');
  });

  it('con una sola entrada (sin falsificación) devuelve esa IP', () => {
    const request = new Request('https://example.com', {
      headers: {
        'x-forwarded-for': '203.0.113.1',
      },
    });
    expect(getClientIP(request)).toBe('203.0.113.1');
  });

  it('debe usar X-Real-IP si no hay X-Forwarded-For', () => {
    const request = new Request('https://example.com', {
      headers: {
        'x-real-ip': '198.51.100.42',
      },
    });
    expect(getClientIP(request)).toBe('198.51.100.42');
  });

  it('debe retornar "unknown" si no hay headers de IP', () => {
    const request = new Request('https://example.com');
    expect(getClientIP(request)).toBe('unknown');
  });

  it('debe priorizar X-Forwarded-For sobre X-Real-IP', () => {
    const request = new Request('https://example.com', {
      headers: {
        'x-forwarded-for': '203.0.113.1',
        'x-real-ip': '198.51.100.42',
      },
    });
    expect(getClientIP(request)).toBe('203.0.113.1');
  });

  it('debe manejar X-Forwarded-For con una sola IP', () => {
    const request = new Request('https://example.com', {
      headers: {
        'x-forwarded-for': '203.0.113.50',
      },
    });
    expect(getClientIP(request)).toBe('203.0.113.50');
  });
});
