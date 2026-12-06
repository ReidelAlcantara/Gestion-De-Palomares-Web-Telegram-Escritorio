// ============================================
// TESTS: Contorno de plataforma QvaPay (F2) + login (F3)
// - detectPlatform con el puente window.QvaPay (prioridades)
// - drawerNavigationEnabled / floatingBottomBarEnabled para qvapay
// - hasRealBackTarget (regla del botón atrás de la mini-app)
// - screenSubtitle (subtítulos del header nativo, ≤48 chars)
// - toQvaPayHapticStyle (mapeo de hápticos)
// - waitForQvaPayBridge (evento qvapay:ready del simulador)
// - qvapayLoginErrorMessage (mapa de códigos de error del login)
// ============================================
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  detectPlatform,
  drawerNavigationEnabled,
  floatingBottomBarEnabled,
  isQvaPayMiniApp,
} from '@/lib/platform';
import {
  hasRealBackTarget,
  screenSubtitle,
  toQvaPayHapticStyle,
  waitForQvaPayBridge,
  isQvaPayBridge,
  qvapayLoginErrorMessage,
  qvapayPaymentErrorMessage,
} from '@/lib/qvapay-client';
import type { Screen } from '@/store/app-store';

// ============================================
// Helpers: simular el entorno del navegador
// ============================================
function fakeBridge() {
  return {
    version: '1',
    launchParams: { slug: 'palomagest', language: 'es' },
    theme: null,
    ready: vi.fn().mockResolvedValue(null),
    close: vi.fn().mockResolvedValue(null),
    getTheme: vi.fn().mockResolvedValue({ mode: 'dark', colors: {} }),
    on: vi.fn(),
    off: vi.fn(),
    auth: {},
    payments: {},
    ui: { mainButton: { set: vi.fn() }, backButton: { set: vi.fn() } },
    openLink: vi.fn(),
    share: vi.fn(),
  };
}

function cleanWindow() {
  delete (window as any).QvaPay;
  delete (window as any).Capacitor;
  delete (window as any).Telegram;
  localStorage.clear();
}

beforeEach(cleanWindow);
afterEach(cleanWindow);

// ============================================
// detectPlatform — prioridad y casos
// ============================================
describe('detectPlatform con mini-app QvaPay', () => {
  it('detecta qvapay cuando el puente está presente', () => {
    (window as any).QvaPay = fakeBridge();
    expect(detectPlatform()).toBe('qvapay');
    expect(isQvaPayMiniApp()).toBe(true);
    expect(isQvaPayBridge()).toBe(true);
  });

  it('no detecta qvapay si el puente es null o de otro tipo', () => {
    (window as any).QvaPay = null;
    expect(isQvaPayMiniApp()).toBe(false);
    (window as any).QvaPay = 'no-objeto';
    expect(isQvaPayMiniApp()).toBe(false);
  });

  it('Capacitor (APK) gana sobre QvaPay (no pueden coexistir, pero el orden es estable)', () => {
    (window as any).Capacitor = { isNativePlatform: () => true };
    (window as any).QvaPay = fakeBridge();
    expect(detectPlatform()).toBe('web');
  });

  it('QvaPay gana sobre Telegram', () => {
    (window as any).QvaPay = fakeBridge();
    (window as any).Telegram = {
      WebApp: { initData: 'user=abc&hash=def' },
    };
    expect(detectPlatform()).toBe('qvapay');
  });

  it('con sesión web guardada pero DENTRO de QvaPay sigue siendo qvapay', () => {
    localStorage.setItem('palomagest-web-token', 'jwt-futuro-de-f3');
    (window as any).QvaPay = fakeBridge();
    expect(detectPlatform()).toBe('qvapay');
  });

  it('sin puente y sin sesión → browser (comportamiento intacto)', () => {
    expect(detectPlatform()).toBe('browser');
  });
});

// ============================================
// Contornos de navegación
// ============================================
describe('contorno de navegación en la mini-app', () => {
  it('qvapay usa drawer lateral (como APK/Telegram)', () => {
    (window as any).QvaPay = fakeBridge();
    expect(drawerNavigationEnabled()).toBe(true);
  });

  it('qvapay NO usa la barra flotante web (usa la acoplada)', () => {
    (window as any).QvaPay = fakeBridge();
    expect(floatingBottomBarEnabled()).toBe(false);
  });

  it('sin puente la barra flotante de web sigue igual', () => {
    expect(floatingBottomBarEnabled()).toBe(true);
  });
});

// ============================================
// Botón atrás — hasRealBackTarget
// ============================================
describe('hasRealBackTarget (regla del botón atrás de la SPA)', () => {
  it('sin historial no hay a dónde volver', () => {
    expect(hasRealBackTarget(['splash'])).toBe(false);
    expect(hasRealBackTarget([])).toBe(false);
  });

  it('con pantalla anterior real sí', () => {
    expect(hasRealBackTarget(['splash', 'dashboard', 'mi-palomar'])).toBe(true);
  });

  it('la splash transitoria nunca es destino (espejo de AndroidBackHandler)', () => {
    // venimos de la splash (arranque) → no hay destino real de retroceso
    expect(hasRealBackTarget(['splash', 'dashboard'])).toBe(false);
    // pantalla anterior real (dashboard) → sí hay destino
    expect(hasRealBackTarget(['splash', 'dashboard', 'mi-palomar'])).toBe(true);
  });
});

// ============================================
// Subtítulos del header nativo
// ============================================
describe('screenSubtitle (header nativo de QvaPay)', () => {
  it('devuelve subtítulo para pantallas mapeadas', () => {
    expect(screenSubtitle('dashboard' as Screen)).toBe('Tu palomar de un vistazo');
    expect(screenSubtitle('licencia' as Screen)).toBe('Licencia Pro');
  });

  it('splash/landing no llevan subtítulo (null)', () => {
    expect(screenSubtitle('splash' as Screen)).toBeNull();
    expect(screenSubtitle('landing' as Screen)).toBeNull();
  });

  it('todos los subtítulos cumplen el límite oficial de 48 caracteres', () => {
    // v4.26.0: 'tips' se retiró (absorbido por el tour de bienvenida)
    // y nació 'tour' (replay del tutorial desde Configuración)
    const screens: Screen[] = [
      'splash', 'landing', 'tour', 'register', 'loft-setup', 'desktop-login',
      'dashboard', 'mi-palomar', 'mi-palomar-add', 'mi-palomar-profile',
      'reproduccion', 'reproduccion-add', 'reproduccion-detail',
      'tratamientos', 'tratamientos-add', 'tratamientos-detail',
      'capturas', 'capturas-add', 'capturas-detail', 'capturas-edit',
      'competiciones', 'compra-venta', 'compra-venta-add',
      'estadisticas', 'configuracion', 'licencia', 'admin',
    ];
    for (const s of screens) {
      const sub = screenSubtitle(s);
      if (sub !== null) {
        expect(sub.length).toBeLessThanOrEqual(48);
        expect(sub.length).toBeGreaterThan(0);
      }
    }
  });
});

// ============================================
// Hápticos — mapeo al puente
// ============================================
describe('toQvaPayHapticStyle', () => {
  it('mapea los estilos directos', () => {
    expect(toQvaPayHapticStyle('light')).toBe('light');
    expect(toQvaPayHapticStyle('medium')).toBe('medium');
    expect(toQvaPayHapticStyle('heavy')).toBe('heavy');
    expect(toQvaPayHapticStyle('success')).toBe('success');
    expect(toQvaPayHapticStyle('error')).toBe('error');
  });

  it("tick no existe en QvaPay → el más sutil disponible (light)", () => {
    expect(toQvaPayHapticStyle('tick')).toBe('light');
  });
});

// ============================================
// Mensajes de error del login (F3)
// ============================================
describe('qvapayLoginErrorMessage', () => {
  it('USER_CANCELLED → null (cancelar el diálogo no es un error)', () => {
    expect(qvapayLoginErrorMessage({ code: 'USER_CANCELLED', message: 'x' })).toBeNull();
  });

  it('NOT_ALLOWED y NETWORK → mensajes accionables en español', () => {
    const notAllowed = qvapayLoginErrorMessage({ code: 'NOT_ALLOWED', message: 'x' });
    expect(notAllowed).toContain('QvaPay');
    const network = qvapayLoginErrorMessage({ code: 'NETWORK', message: 'x' });
    expect(network).toContain('conexión');
  });

  it('BUSY / FAILED / codes desconocidos → mensaje genérico de reintento', () => {
    for (const code of ['BUSY', 'FAILED', 'UNKNOWN_METHOD', 'INVOICE_APP_MISMATCH']) {
      const msg = qvapayLoginErrorMessage({ code, message: 'x' } as never);
      expect(msg!.toLowerCase()).toContain('inténtalo');
    }
    // Error que no es del puente (fetch roto, etc.)
    expect(qvapayLoginErrorMessage(new Error('boom'))!.toLowerCase()).toContain('inténtalo');
    expect(qvapayLoginErrorMessage(null)!.toLowerCase()).toContain('inténtalo');
  });
});

// ============================================
// Espera del puente (simulador)
// ============================================
describe('waitForQvaPayBridge', () => {
  it('resuelve true inmediatamente si el puente ya existe', async () => {
    (window as any).QvaPay = fakeBridge();
    await expect(waitForQvaPayBridge(50)).resolves.toBe(true);
  });

  it('resuelve con el evento qvapay:ready (carrera del simulador)', async () => {
    const p = waitForQvaPayBridge(2000);
    // el simulador inyecta el puente un tick después
    setTimeout(() => {
      (window as any).QvaPay = fakeBridge();
      window.dispatchEvent(new Event('qvapay:ready'));
    }, 20);
    await expect(p).resolves.toBe(true);
  });

  it('resuelve false tras el timeout en navegador normal', async () => {
    vi.useFakeTimers();
    const p = waitForQvaPayBridge(100);
    // avanzar el tiempo sin inyectar puente
    vi.advanceTimersByTime(150);
    await expect(p).resolves.toBe(false);
    vi.useRealTimers();
  });
});

// ============================================
// qvapayPaymentErrorMessage (F4: errores de payInvoice)
// ============================================
describe('qvapayPaymentErrorMessage', () => {
  it('USER_CANCELLED → null (cerrar la hoja de pago no es un error)', () => {
    expect(qvapayPaymentErrorMessage({ code: 'USER_CANCELLED', message: 'x' })).toBeNull();
  });

  it('NOT_ALLOWED → mensaje de KYC accionable', () => {
    const msg = qvapayPaymentErrorMessage({ code: 'NOT_ALLOWED', message: 'x' });
    expect(msg).toContain('KYC');
  });

  it('BUSY → ventana de pago ya abierta', () => {
    const msg = qvapayPaymentErrorMessage({ code: 'BUSY', message: 'x' });
    expect(msg).toContain('ventana');
  });

  it('NETWORK → sin conexión', () => {
    const msg = qvapayPaymentErrorMessage({ code: 'NETWORK', message: 'x' });
    expect(msg).toContain('internet');
  });

  it('FAILED / INVOICE_APP_MISMATCH / error sin code → reintento genérico', () => {
    expect(qvapayPaymentErrorMessage({ code: 'FAILED', message: 'x' })).toContain('pago no se completó');
    expect(qvapayPaymentErrorMessage({ code: 'INVOICE_APP_MISMATCH', message: 'x' })).toContain('factura');
    expect(qvapayPaymentErrorMessage(new Error('cualquier cosa'))).toContain('pago no se completó');
    expect(qvapayPaymentErrorMessage(null)).toContain('pago no se completó');
  });
});
