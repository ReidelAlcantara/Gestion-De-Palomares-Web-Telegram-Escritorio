// ============================================
// TESTS lib/telegram-initdata (v4.8.1)
// ============================================
// Bug del dueño (27-11-2026): «dos cuentas distintas y ambas ponen
// "Tu sesión de Telegram no es válida o expiró"». Dos causas cubiertas:
//
// (a) CRÍTICA — en @telegram-apps/init-data-node 1.2.2 validate()
//     retorna undefined cuando la firma es válida: el login leía
//     data.user de ese retorno → siempre 'no-user' → 401 para TODAS
//     las cuentas desde 6932dad (14-nov). El usuario sale de parse().
// (b) Secundaria — Telegram mantiene vivo el webview de la mini-app
//     y su initData conserva el auth_date del primer arranque; con la
//     ventana de 24 h, todo webview con más de un día quedaba en 401.
//
// Verifica:
//   1. REGRESIÓN (a): initData firmada válida CON user → ok + user.id
//      (antes: 'no-user' por leer el retorno de validate()).
//   2. initData de 3 días (rechazada por la ventana vieja de 24 h)
//      pasa con la ventana de 7 días — regresión (b).
//   3. Multi-token: firmada por TELEGRAM_BOT_TOKEN_ALT → ok.
//   4. ALT con varios tokens separados por coma → ok.
//   5. Firmada por un token desconocido → invalid-signature.
//   6. auth_date de 8 días → expired.
//   7. Sin user embebido → no-user (caso real, no el falso positivo).
//   8. Sin tokens configurados → invalid-signature (fail-closed).
//   9. getInitDataBotTokens: dedupe y recorte de espacios.
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { sign, signData } from '@telegram-apps/init-data-node';

// El módulo lee las env en CADA llamada (getInitDataBotTokens), así
// que cada test puede fijar las suyas sin módulos aislados.
import {
  validateInitData,
  getInitDataBotTokens,
  TELEGRAM_INITDATA_MAX_AGE_S,
} from '../telegram-initdata';

const PRIMARY = 'token-principal-del-bot';
const ALT = 'token-del-bot-alternativo';
const UNKNOWN = 'token-de-otro-bot';

/** Firma una initData de prueba como lo hace Telegram (lib oficial). */
function signedInitData(
  token: string,
  authDate: Date,
  user: { id: number; firstName?: string } | null = { id: 987654, firstName: 'Criador' },
): string {
  // El tipo SignData exige `signature` (Ed25519) pero sign() lo omite
  // si no está — cast: Telegram no siempre lo incluye tampoco.
  return sign(
    (user ? { user } : {}) as Parameters<typeof sign>[0],
    token,
    authDate,
    signData as Parameters<typeof sign>[3],
  );
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv('TELEGRAM_BOT_TOKEN', PRIMARY);
  delete process.env.TELEGRAM_BOT_TOKEN_ALT;
});

afterEach(() => {
  vi.unstubAllEnvs();
  delete process.env.TELEGRAM_BOT_TOKEN_ALT;
});

describe('regresión del bug crítico: validate() no retorna datos', () => {
  it('initData firmada válida CON user → ok + user.id (antes: "no-user" siempre)', () => {
    const initData = signedInitData(PRIMARY, new Date());
    const result = validateInitData(initData);
    // En la lib 1.2.2 validate() retorna undefined: si el código lee
    // data.user de ahí, este test falla con 'no-user' — exactamente
    // el 401 masivo reportado.
    expect(result).toEqual({
      ok: true,
      user: { id: 987654, username: undefined, firstName: 'Criador' },
    });
  });
});

describe('ventana de frescura (regresión del bug v4.8.1)', () => {
  it('acepta initData de 3 días — con la ventana vieja de 24 h rebotaba', () => {
    const initData = signedInitData(PRIMARY, new Date(Date.now() - 3 * 24 * 60 * 60 * 1000));
    expect(validateInitData(initData)).toEqual({
      ok: true,
      user: { id: 987654, username: undefined, firstName: 'Criador' },
    });
  });

  it('la ventana es de 7 días (no la de 24 h vieja)', () => {
    expect(TELEGRAM_INITDATA_MAX_AGE_S).toBe(7 * 24 * 60 * 60);
  });

  it('rechaza initData de 8 días → expired', () => {
    const initData = signedInitData(PRIMARY, new Date(Date.now() - 8 * 24 * 60 * 60 * 1000));
    expect(validateInitData(initData)).toEqual({ ok: false, reason: 'expired' });
  });
});

describe('multi-token', () => {
  it('acepta la firma del token principal', () => {
    const initData = signedInitData(PRIMARY, new Date());
    expect(validateInitData(initData).ok).toBe(true);
  });

  it('acepta la firma de TELEGRAM_BOT_TOKEN_ALT (mini-app movida de bot)', () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN_ALT', ALT);
    const initData = signedInitData(ALT, new Date());
    expect(validateInitData(initData).ok).toBe(true);
  });

  it('acepta ALT con varios tokens separados por coma', () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN_ALT', `  ${ALT} , ${UNKNOWN}  `);
    const initData = signedInitData(UNKNOWN, new Date());
    expect(validateInitData(initData).ok).toBe(true);
  });

  it('rechaza la firma de un token no configurado → invalid-signature', () => {
    const initData = signedInitData(UNKNOWN, new Date());
    expect(validateInitData(initData)).toEqual({ ok: false, reason: 'invalid-signature' });
  });

  it('sin tokens configurados → invalid-signature (fail-closed, no crash)', () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '');
    expect(validateInitData(signedInitData(PRIMARY, new Date())))
      .toEqual({ ok: false, reason: 'invalid-signature' });
  });
});

describe('casos límite', () => {
  it('initData válida pero sin user → no-user', () => {
    const initData = signedInitData(PRIMARY, new Date(), null);
    expect(validateInitData(initData)).toEqual({ ok: false, reason: 'no-user' });
  });

  it('getInitDataBotTokens deduplica y recorta espacios', () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN_ALT', ` ${PRIMARY} , ${ALT} ,,`);
    expect(getInitDataBotTokens()).toEqual([PRIMARY, ALT]);
  });

  it('expired gana sobre invalid-signature cuando ambos motivos aparecen', () => {
    // Firmada por el bot principal pero con 8 días: el motivo que
    // puede resolver el usuario (cerrar la mini-app) es el que se
    // reporta aunque otros tokens den firma inválida.
    vi.stubEnv('TELEGRAM_BOT_TOKEN_ALT', UNKNOWN);
    const initData = signedInitData(PRIMARY, new Date(Date.now() - 8 * 24 * 60 * 60 * 1000));
    expect(validateInitData(initData)).toEqual({ ok: false, reason: 'expired' });
  });
});
