// ============================================
// TESTS: flujo de activación manual v4.5.0
// ============================================
// Cubre la lógica de src/lib/license-manual.ts:
//   - generateRequestCode: formato LQ-XXXXX sin caracteres ambiguos
//   - getManualPaymentConfig: lectura de env vars (con y sin precio)
//   - buildUserPaymentInstructions: tarjeta completa vs reserva sin
//     configurar; el código siempre aparece y se escapa
//   - buildAdminRequestNotification: la identidad ya NO depende del
//     telegramId (regresión del "Telegram ID: null" del 27-11-2026)
//   - resolveActivationTarget: código LQ → solicitud+usuario;
//     telegramId numérico → histórico; userId cuid → fallback
//   - resolveUserNotificationChannel: canal real para identidades
//     QvaPay/email (telegramId null → contactTelegramId)
// ============================================

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock del módulo db antes de importar la lib ──
vi.mock('@/lib/db', () => {
  const dbMock = {
    licenseRequest: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
  };
  return { db: dbMock };
});

import {
  buildAdminRequestNotification,
  buildUserPaymentInstructions,
  extractContactTelegramId,
  formatUserIdentity,
  generateRequestCode,
  getManualPaymentConfig,
  resolveActivationTarget,
  resolveUserNotificationChannel,
} from '@/lib/license-manual';
import { db } from '@/lib/db';

const dbMock = vi.mocked(db, true);

// ── generateRequestCode ──
describe('generateRequestCode (v4.5.0)', () => {
  it('genera códigos con formato LQ-XXXXX (5 caracteres)', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateRequestCode();
      expect(code).toMatch(/^LQ-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/);
    }
  });

  it('excluye los caracteres ambiguos 0/O/1/I/L de la parte aleatoria', () => {
    for (let i = 0; i < 100; i++) {
      const code = generateRequestCode();
      // El prefijo "LQ-" es fijo; la ambigüedad importa en los 5
      // caracteres que el admin teclea: /activar LQ-XXXXX
      expect(code.slice(3)).not.toMatch(/[0O1IL]/);
    }
  });

  it('genera códigos distintos en sucesión (entropía real)', () => {
    const seen = new Set(Array.from({ length: 200 }, () => generateRequestCode()));
    expect(seen.size).toBeGreaterThan(150);
  });
});

// ── getManualPaymentConfig ──
describe('getManualPaymentConfig (v4.5.0)', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it('lee tarjeta, móvil a confirmar, titular, banco y precio CUP del entorno', () => {
    vi.stubEnv('MANUAL_PAYMENT_CARD', ' 9227 9598 7111 2345 ');
    vi.stubEnv('MANUAL_PAYMENT_HOLDER', 'Reidel Alcantara');
    vi.stubEnv('MANUAL_PAYMENT_BANK', 'BPA');
    vi.stubEnv('MANUAL_PAYMENT_MOBILE', ' 55000581 ');
    vi.stubEnv('MANUAL_PAYMENT_PRICE_CUP', '1150');

    const config = getManualPaymentConfig();
    expect(config.card).toBe('9227 9598 7111 2345'); // trim
    expect(config.holder).toBe('Reidel Alcantara');
    expect(config.bank).toBe('BPA');
    expect(config.mobile).toBe('55000581'); // trim
    expect(config.priceCup).toBe(1150);
  });

  it('sin env vars: tarjeta null y precio CUP por DEFECTO 1000 (v4.8.0)', () => {
    const config = getManualPaymentConfig();
    expect(config.card).toBeNull();
    expect(config.holder).toBeNull();
    expect(config.bank).toBeNull();
    expect(config.mobile).toBeNull();
    // v4.8.0: tarifa del dueño — 1000 CUP/año por defecto (la env lo ajusta)
    expect(config.priceCup).toBe(1000);
  });

  it('un precio no numérico o negativo cae al default 1000 (nunca 0/negativo)', () => {
    vi.stubEnv('MANUAL_PAYMENT_PRICE_CUP', 'abc');
    expect(getManualPaymentConfig().priceCup).toBe(1000);
    vi.stubEnv('MANUAL_PAYMENT_PRICE_CUP', '-500');
    expect(getManualPaymentConfig().priceCup).toBe(1000);
  });
});

// ── buildUserPaymentInstructions ──
describe('buildUserPaymentInstructions (v4.5.0)', () => {
  it('con tarjeta configurada incluye tarjeta, titular, banco, código y pasos', () => {
    const text = buildUserPaymentInstructions(
      { card: '9227 9598 7111 2345', holder: 'Reidel A', bank: 'BPA', mobile: null, priceCup: 1150 },
      'LQ-7K3M9'
    );
    expect(text).toContain('LQ-7K3M9');
    expect(text).toContain('9227 9598 7111 2345');
    expect(text).toContain('Reidel A');
    expect(text).toContain('BPA');
    expect(text).toContain('1.150 CUP');
    expect(text).toContain('captura');
    expect(text).toContain('Cuba');
  });

  it('incluye el móvil a confirmar cuando está configurado (v4.5.2)', () => {
    const text = buildUserPaymentInstructions(
      { card: '9238 1299 7800 7104', holder: null, bank: null, mobile: '55000581', priceCup: 1150 },
      'LQ-7K3M9'
    );
    expect(text).toContain('Móvil a confirmar');
    expect(text).toContain('55000581');
  });

  it('sin móvil configurado NO muestra la línea de móvil (degradación elegante)', () => {
    const text = buildUserPaymentInstructions(
      { card: '9238 1299 7800 7104', holder: 'Reidel A', bank: 'BPA', mobile: null, priceCup: null },
      'LQ-7K3M9'
    );
    expect(text).not.toContain('Móvil a confirmar');
    expect(text).toContain('9238 1299 7800 7104');
  });

  it('los datos opcionales vacíos no dejan líneas de relleno («—»)', () => {
    const text = buildUserPaymentInstructions(
      { card: '9238 1299 7800 7104', holder: null, bank: null, mobile: '55000581', priceCup: 1150 },
      'LQ-7K3M9'
    );
    expect(text).not.toContain('—'); // sin Titular: — / Banco: —
    expect(text).not.toContain('Titular');
    expect(text).not.toContain('Banco');
  });

  it('sin tarjeta configurada NO expone datos bancarios y pide esperar al admin', () => {
    const text = buildUserPaymentInstructions(
      { card: null, holder: null, bank: null, mobile: null, priceCup: null },
      'LQ-7K3M9'
    );
    expect(text).toContain('LQ-7K3M9');
    expect(text).not.toContain('Tarjeta');
    expect(text).toContain('administrador');
  });

  it('sin precio CUP el importe queda a confirmación del admin (no inventa cifras)', () => {
    const text = buildUserPaymentInstructions(
      { card: '1234', holder: 'X', bank: 'BPA', mobile: null, priceCup: null },
      'LQ-7K3M9'
    );
    expect(text).not.toMatch(/\d+ CUP/);
    expect(text).toContain('cambio vigente');
  });

  it('escapa el código por si el alfabeto cambiara (Markdown seguro)', () => {
    const text = buildUserPaymentInstructions(
      { card: null, holder: null, bank: null, mobile: null, priceCup: null },
      'LQ_7K3M9' // hipotético código con _ (fuera del alfabeto real)
    );
    expect(text).toContain('LQ\\_7K3M9');
  });
});

// ── formatUserIdentity: la regresión del "Telegram ID: null" ──
describe('formatUserIdentity (regresión 27-11-2026)', () => {
  it('con telegramId muestra Telegram', () => {
    expect(
      formatUserIdentity({ id: 'u1', username: 'Roberto', telegramId: '123', qvaPayUsername: null })
    ).toBe('Telegram `123`');
  });

  it('SIN telegramId (identidad QvaPay) muestra QvaPay @username — no "null"', () => {
    const identity = formatUserIdentity({
      id: 'u1',
      username: 'Roberto',
      telegramId: null, // cuenta QvaPay: este era el bug
      qvaPayUsername: 'roberto_m',
    });
    expect(identity).toBe('QvaPay @roberto_m');
    expect(identity).not.toContain('null');
  });

  it('sin telegramId ni QvaPay cae al email de la cuenta', () => {
    expect(
      formatUserIdentity({
        id: 'u1',
        username: 'Roberto',
        telegramId: null,
        qvaPayUsername: null,
        emailAccount: { email: 'roberto@ejemplo.cu' },
      })
    ).toBe('email roberto@ejemplo.cu');
  });
});

// ── buildAdminRequestNotification ──
describe('buildAdminRequestNotification (v4.5.0)', () => {
  const baseRequest = {
    id: 'req1',
    requestCode: 'LQ-7K3M9',
    contactTelegramId: '998877',
    priceCup: 1150,
    proofFileId: null,
    proofReceivedAt: null,
    status: 'PENDING' as const,
    createdAt: new Date(),
    user: {
      id: 'user1',
      username: 'Roberto Morales',
      telegramId: null, // ← el caso real del 27-11-2026
      qvaPayUsername: 'roberto_m',
      emailAccount: null,
    },
  };

  it('incluye el código corto y el comando /activar con el código (no con null)', () => {
    const text = buildAdminRequestNotification(baseRequest, {
      card: '1234', holder: 'X', bank: 'BPA', mobile: null, priceCup: 1150,
    });
    expect(text).toContain('LQ-7K3M9');
    expect(text).toContain('/activar LQ-7K3M9');
    expect(text).toContain('/rechazar LQ-7K3M9');
    expect(text).not.toContain('/activar null');
  });

  it('muestra la identidad QvaPay cuando el telegramId de la cuenta es null', () => {
    const text = buildAdminRequestNotification(baseRequest, {
      card: null, holder: null, bank: null, mobile: null, priceCup: null,
    });
    expect(text).toContain('QvaPay @roberto_m');
    expect(text).not.toContain('Telegram `null`');
  });

  it('muestra el canal de contacto del bot cuando existe', () => {
    const text = buildAdminRequestNotification(baseRequest, {
      card: null, holder: null, bank: null, mobile: null, priceCup: null,
    });
    expect(text).toContain('998877');
  });
});

// ── resolveActivationTarget ──
describe('resolveActivationTarget (v4.5.0)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('un código LQ válido resuelve por requestCode (cualquier identidad)', async () => {
    dbMock.licenseRequest.findUnique.mockResolvedValue({
      id: 'req1',
      requestCode: 'LQ-7K3M9',
      contactTelegramId: '998877',
      priceCup: null,
      proofFileId: null,
      proofReceivedAt: null,
      status: 'PENDING',
      createdAt: new Date(),
      user: { id: 'user1', username: 'Roberto', telegramId: null, qvaPayUsername: null, emailAccount: null },
    } as never);

    const target = await resolveActivationTarget('LQ-7K3M9');
    expect(dbMock.licenseRequest.findUnique).toHaveBeenCalledWith({
      where: { requestCode: 'LQ-7K3M9' },
      include: { user: { include: { emailAccount: true } } },
    });
    expect(target?.user.id).toBe('user1');
    expect(target?.request?.requestCode).toBe('LQ-7K3M9');
  });

  it('un telegramId numérico usa el lookup histórico por users.telegramId', async () => {
    dbMock.user.findUnique.mockResolvedValue({
      id: 'user2',
      username: 'Telegram User',
      telegramId: '123456',
    } as never);
    dbMock.licenseRequest.findFirst.mockResolvedValue(null as never);

    const target = await resolveActivationTarget('123456');
    expect(dbMock.user.findUnique).toHaveBeenCalledWith({
      where: { telegramId: '123456' },
      include: { emailAccount: true },
    });
    expect(target?.user.id).toBe('user2');
  });

  it('un userId (cuid) resuelve por id — fallback para el panel web', async () => {
    dbMock.user.findUnique.mockResolvedValue({
      id: 'cuid123',
      username: 'Web User',
      telegramId: null,
    } as never);
    dbMock.licenseRequest.findFirst.mockResolvedValue(null as never);

    const target = await resolveActivationTarget('cuid123');
    expect(dbMock.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'cuid123' },
      include: { emailAccount: true },
    });
    expect(target?.user.id).toBe('cuid123');
  });

  it('sin coincidencia devuelve null (el admin ve el mensaje de error)', async () => {
    dbMock.licenseRequest.findUnique.mockResolvedValue(null as never);
    expect(await resolveActivationTarget('LQ-ZZZZZ')).toBeNull();
  });
});

// ── resolveUserNotificationChannel ──
describe('resolveUserNotificationChannel (v4.5.0)', () => {
  it('prioriza el telegramId de la cuenta', () => {
    expect(
      resolveUserNotificationChannel({ id: 'u', username: 'x', telegramId: '111' }, {
        id: 'r', requestCode: null, contactTelegramId: '222', priceCup: null,
        proofFileId: null, proofReceivedAt: null, status: 'PENDING', createdAt: new Date(),
        user: { id: 'u', username: 'x', telegramId: '111', qvaPayUsername: null },
      })
    ).toBe('111');
  });

  it('con telegramId null usa el canal de contacto de la solicitud (identidad QvaPay)', () => {
    const channel = resolveUserNotificationChannel(
      { id: 'u', username: 'x', telegramId: null },
      {
        id: 'r', requestCode: 'LQ-7K3M9', contactTelegramId: '998877', priceCup: null,
        proofFileId: null, proofReceivedAt: null, status: 'PENDING', createdAt: new Date(),
        user: { id: 'u', username: 'x', telegramId: null, qvaPayUsername: 'y' },
      }
    );
    expect(channel).toBe('998877');
  });

  it('sin canal de ningún tipo devuelve null (el aviso se omite sin romper)', () => {
    expect(
      resolveUserNotificationChannel({ id: 'u', username: 'x', telegramId: null }, null)
    ).toBeNull();
  });
});

// ── extractContactTelegramId ──
describe('extractContactTelegramId (v4.5.0)', () => {
  it('sin cabecera devuelve null', () => {
    const req = new Request('https://app.cu/api/license/request', {
      method: 'POST',
    });
    expect(extractContactTelegramId(req)).toBeNull();
  });

  it('con initData de firma inválida devuelve null (nunca se confía el header)', () => {
    const req = new Request('https://app.cu/api/license/request', {
      method: 'POST',
      headers: {
        'X-Telegram-Contact-Data':
          'user=' + encodeURIComponent('{"id":42}') + '&auth_date=9999999999&hash=deadbeef',
      },
    });
    // Sin TELEGRAM_BOT_TOKEN en el entorno de test → null temprano.
    // Con token, validate() rechazaría la firma falsa igualmente.
    expect(extractContactTelegramId(req)).toBeNull();
  });
});
