// ============================================
// TESTS - telegram-identity.ts (F6 → v4.6.0)
// Cubre:
// - get/set/clear de la elección en localStorage (round-trip)
// - valores inválidos/ausentes → null (comportamiento histórico)
// - v4.6.0: el valor legado 'qvapay' se lee como null (identidad
//   QvaPay retirada del canal Telegram — auth exclusiva)
// - setTelegramIdentityChoice anuncia el cambio por CustomEvent
// - isTelegramAuthenticated: matriz de la decisión de sesión del
//   canal Telegram (initData vs sesión cerrada)
// ============================================
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  TELEGRAM_IDENTITY_KEY,
  TELEGRAM_IDENTITY_EVENT,
  getTelegramIdentityChoice,
  setTelegramIdentityChoice,
  clearTelegramIdentityChoice,
  isTelegramAuthenticated,
  getTelegramInitData,
  parseTelegramUserFromInitData,
} from '@/lib/telegram-identity';

describe('get/set/clearTelegramIdentityChoice', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('sin clave guardada devuelve null (comportamiento histórico)', () => {
    expect(getTelegramIdentityChoice()).toBeNull();
  });

  it('guarda y recupera cada valor válido', () => {
    for (const choice of ['telegram', 'logged-out'] as const) {
      setTelegramIdentityChoice(choice);
      expect(getTelegramIdentityChoice()).toBe(choice);
    }
  });

  it("v4.6.0: el valor legado 'qvapay' se lee como null (identidad retirada)", () => {
    localStorage.setItem(TELEGRAM_IDENTITY_KEY, 'qvapay');
    expect(getTelegramIdentityChoice()).toBeNull();
  });

  it('valores basura en localStorage se ignoran (→ null)', () => {
    localStorage.setItem(TELEGRAM_IDENTITY_KEY, 'google');
    expect(getTelegramIdentityChoice()).toBeNull();
  });

  it('clearTelegramIdentityChoice borra la clave', () => {
    setTelegramIdentityChoice('telegram');
    clearTelegramIdentityChoice();
    expect(getTelegramIdentityChoice()).toBeNull();
  });

  it('setTelegramIdentityChoice anuncia el cambio por CustomEvent', () => {
    const spy = vi.fn();
    window.addEventListener(TELEGRAM_IDENTITY_EVENT, spy);
    setTelegramIdentityChoice('telegram');
    expect(spy).toHaveBeenCalledTimes(1);
    expect((spy.mock.calls[0][0] as CustomEvent).detail).toBe('telegram');
    window.removeEventListener(TELEGRAM_IDENTITY_EVENT, spy);
  });

  it('clearTelegramIdentityChoice también anuncia (detail null)', () => {
    const spy = vi.fn();
    window.addEventListener(TELEGRAM_IDENTITY_EVENT, spy);
    clearTelegramIdentityChoice();
    expect(spy).toHaveBeenCalledTimes(1);
    expect((spy.mock.calls[0][0] as CustomEvent).detail).toBeNull();
    window.removeEventListener(TELEGRAM_IDENTITY_EVENT, spy);
  });
});

describe('isTelegramAuthenticated', () => {
  it('sin elección: initData autentica (usuarios existentes del canal)', () => {
    expect(isTelegramAuthenticated({ choice: null, hasTelegramUser: true })).toBe(true);
  });

  it('sin elección y sin initData: NO autenticado', () => {
    expect(isTelegramAuthenticated({ choice: null, hasTelegramUser: false })).toBe(false);
  });

  it("elección 'telegram': initData autentica (tap explícito ya dado)", () => {
    expect(isTelegramAuthenticated({ choice: 'telegram', hasTelegramUser: true })).toBe(true);
  });

  it("elección 'telegram' sin initData (webview raro): NO autenticado", () => {
    expect(isTelegramAuthenticated({ choice: 'telegram', hasTelegramUser: false })).toBe(false);
  });

  it("estado 'logged-out': NADA autentica", () => {
    // La initData del webview sigue presente tras cerrar sesión, pero
    // el usuario decidió salir: la pantalla de acceso manda.
    expect(isTelegramAuthenticated({ choice: 'logged-out', hasTelegramUser: true })).toBe(false);
    expect(isTelegramAuthenticated({ choice: 'logged-out', hasTelegramUser: false })).toBe(false);
  });
});


// ============================================
// v4.3.7 — initData robusta (bug: auth en bucle tras el registro en
// webviews sin el puente nativo de telegram.org)
// ============================================
describe('getTelegramInitData / parseTelegramUserFromInitData (v4.3.7)', () => {
  const realLocation = window.location;

  afterEach(() => {
    // restaurar window.Telegram y la URL
    delete (window as unknown as { Telegram?: unknown }).Telegram;
    vi.stubGlobal('location', realLocation);
    vi.unstubAllGlobals();
  });

  function stubUrl(url: string) {
    vi.stubGlobal('location', new URL(url));
  }

  it('sin puente nativo: lee tgWebAppData del hash de la URL', () => {
    // Telegram codifica la initData ENTERA como valor de tgWebAppData con
    // DOBLE %-encoding (el JSON interno ya venía urlencoded: %22 → %2522).
    // Un solo decode de URLSearchParams revive la cadena EXACTA que fue
    // firmada con HMAC — la que el servidor valida.
    stubUrl('https://gestiondepalomares.cu/#tgWebAppData=query%3D1%26user%3D%257B%2522id%2522%253A42%257D');
    expect(getTelegramInitData()).toBe('query=1&user=%7B%22id%22%3A42%7D');
  });

  it('sin puente nativo: lee tgWebAppData del search si no está en el hash', () => {
    stubUrl('https://gestiondepalomares.cu/?tgWebAppData=query%3D1');
    expect(getTelegramInitData()).toBe('query=1');
  });

  it('el puente nativo manda sobre la URL', () => {
    stubUrl('https://gestiondepalomares.cu/#tgWebAppData=url-data');
    (window as unknown as { Telegram: unknown }).Telegram = {
      WebApp: { initData: 'bridge-data' },
    };
    expect(getTelegramInitData()).toBe('bridge-data');
  });

  it('sin initData de ningún tipo → null', () => {
    stubUrl('https://gestiondepalomares.cu/');
    expect(getTelegramInitData()).toBeNull();
  });

  it('parsea el usuario embebido en la initData (user=… JSON urlencoded)', () => {
    const initData = 'query_id=AA&user=' + encodeURIComponent(JSON.stringify({ id: 777, first_name: 'Reidel', username: 'reidel' })) + '&auth_date=1&hash=x';
    const u = parseTelegramUserFromInitData(initData);
    expect(u).not.toBeNull();
    expect(u?.id).toBe(777);
    expect(u?.first_name).toBe('Reidel');
    expect(u?.username).toBe('reidel');
  });

  it('initData sin user o con user corrupto → null (sin lanzar)', () => {
    expect(parseTelegramUserFromInitData('query_id=AA&hash=x')).toBeNull();
    expect(parseTelegramUserFromInitData('user=no-es-json')).toBeNull();
    expect(parseTelegramUserFromInitData('user=' + encodeURIComponent(JSON.stringify({ sin: 'id' })))).toBeNull();
  });
});
