// ============================================
// QVAPAY CLIENT BRIDGE - PalomaGest (F2)
// ============================================
// Tipos y utilidades de CLIENTE para el puente window.QvaPay
// de las mini-apps (docs: /docs/miniapps/sdk).
//
// OJO: este archivo es cliente puro. El núcleo de servidor
// (init_data, facturas, webhook) vive en src/lib/qvapay.ts
// (server-only). No mezclar.
//
// El puente lo inyecta la app de QvaPay antes de que cargue la
// página; en el simulador lo inyecta sdk-sim.js (cargado con
// beforeInteractive en layout.tsx para que exista ANTES de la
// hidratación — misma técnica que telegram-web-app.js).
// ============================================

// ---------- Tipos del puente (SDK v1, docs oficiales) ----------

export interface QvaPayTheme {
  mode: 'light' | 'dark';
  colors: {
    bg: string;
    surface: string;
    text: string;
    primary: string;
  };
}

export interface QvaPayHeaderAction {
  id: string;
  icon: string;
  label: string;
  badge?: number;
}

export interface QvaPayLoginResult {
  init_data: string;
  hash: string;
  scopes: string[];
}

export interface QvaPayPayResult {
  status: 'paid';
  transaction_uuid: string;
}

/** Error con el que rechazan TODAS las promesas del puente. */
export interface QvaPayBridgeError {
  code:
    | 'USER_CANCELLED'
    | 'NOT_ALLOWED'
    | 'INVALID_PARAMS'
    | 'UNKNOWN_METHOD'
    | 'BUSY'
    | 'NETWORK'
    | 'INVOICE_APP_MISMATCH'
    | 'FAILED';
  message: string;
}

export interface QvaPayBridge {
  version: string;
  launchParams: { slug: string; language: string } | null;
  theme: QvaPayTheme | null;
  ready(): Promise<null>;
  close(): Promise<null>;
  getTheme(): Promise<QvaPayTheme>;
  on(
    event: 'themeChanged' | 'backButton' | 'mainButton' | 'headerAction',
    cb: (payload: any) => void
  ): void;
  off(
    event: 'themeChanged' | 'backButton' | 'mainButton' | 'headerAction',
    cb: (payload: any) => void
  ): void;
  auth: {
    requestLogin(opts?: { scopes?: string[] }): Promise<QvaPayLoginResult>;
  };
  payments: {
    payInvoice(invoiceUuid: string): Promise<QvaPayPayResult>;
  };
  ui: {
    header?: {
      set(opts: {
        subtitle?: string | null;
        actions?: QvaPayHeaderAction[] | null;
      }): Promise<null>;
    };
    colors?: {
      set(opts: { header?: string | null; background?: string | null }): Promise<null>;
    };
    mainButton: {
      set(opts: {
        text?: string;
        visible?: boolean;
        loading?: boolean;
        enabled?: boolean;
      }): Promise<null>;
    };
    backButton: {
      set(opts: { visible: boolean }): Promise<null>;
    };
    haptic(style?: 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error'): Promise<null>;
    toast(message: string, opts?: { type?: 'info' | 'success' | 'error' }): Promise<null>;
  };
  openLink(url: string): Promise<null>;
  share(opts?: { text?: string }): Promise<null>;
}

declare global {
  interface Window {
    QvaPay?: QvaPayBridge;
  }
}

// ---------- Detección del puente ----------

/** ¿El puente window.QvaPay está presente YA? (síncrono) */
export function isQvaPayBridge(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof window.QvaPay === 'object' && window.QvaPay !== null;
}

/**
 * Espera al puente resolviendo una promesa. En la app real el puente
 * ya existe (resolución inmediata); en el simulador, si nuestro código
 * corriera antes que sdk-sim.js, el evento `qvapay:ready` lo anuncia
 * (docs SDK). Con timeout para no colgar navegadores normales.
 */
export function waitForQvaPayBridge(timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') return resolve(false);
    if (isQvaPayBridge()) return resolve(true);
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('qvapay:ready', onReady);
      clearTimeout(timer);
      resolve(ok);
    };
    const onReady = () => finish(isQvaPayBridge());
    window.addEventListener('qvapay:ready', onReady, { once: true });
    const timer = setTimeout(() => finish(isQvaPayBridge()), timeoutMs);
  });
}

// ---------- Hápticos: unificación con src/lib/haptics.ts ----------

/** Mapea los estilos internos de PalomaGest a los del puente QvaPay. */
export function toQvaPayHapticStyle(
  style: 'light' | 'medium' | 'heavy' | 'success' | 'error' | 'tick'
): 'light' | 'medium' | 'heavy' | 'success' | 'error' {
  switch (style) {
    case 'medium':
      return 'medium';
    case 'heavy':
      return 'heavy';
    case 'success':
      return 'success';
    case 'error':
      return 'error';
    // 'tick' no existe en QvaPay: el más sutil disponible
    case 'tick':
    case 'light':
    default:
      return 'light';
  }
}

// ---------- Subtítulo del header nativo por pantalla ----------

import type { Screen } from '@/store/app-store';

/**
 * Subtítulo de una línea (≤48 chars, docs) para la barra superior
 * nativa de QvaPay en cada pantalla de la SPA. null = sin subtítulo.
 */
const SUBTITLE_BY_SCREEN: Partial<Record<Screen, string | null>> = {
  splash: null,
  landing: null,
  register: 'Crear tu cuenta',
  'loft-setup': 'Configura tu palomar',
  'desktop-login': 'Iniciar sesión',
  dashboard: 'Tu palomar de un vistazo',
  'mi-palomar': 'Mi Palomar · tus palomas',
  'mi-palomar-add': 'Añadir paloma',
  'mi-palomar-profile': 'Ficha de la paloma',
  reproduccion: 'Reproducción · parejas y nidadas',
  'reproduccion-add': 'Nueva pareja',
  'reproduccion-detail': 'Detalle de la nidada',
  tratamientos: 'Tratamientos médicos',
  'tratamientos-add': 'Nuevo tratamiento',
  'tratamientos-detail': 'Detalle del tratamiento',
  capturas: 'Capturas y competiciones',
  'capturas-add': 'Registrar captura',
  'capturas-detail': 'Detalle de la captura',
  'capturas-edit': 'Editar captura',
  competiciones: 'Competiciones',
  'compra-venta': 'Compra y venta',
  'compra-venta-add': 'Nueva transacción',
  estadisticas: 'Estadísticas del palomar',
  configuracion: 'Configuración',
  licencia: 'Licencia Pro',
  admin: 'Administración',
  // v4.26.0: replay del tour de bienvenida (antes 'tips' — pantalla
  // retirada al absorber su contenido el tour de bienvenida)
  tour: 'Tutorial de la app',
};

export function screenSubtitle(screen: Screen): string | null {
  return SUBTITLE_BY_SCREEN[screen] ?? null;
}

// ---------- Botón atrás (SPA sin history del navegador) ----------

/**
 * ¿Hay a dónde volver en el historial interno de la SPA?
 * Espejo de la regla de AndroidBackHandler: la pantalla 'splash'
 * es transitoria y nunca es destino de retroceso.
 */
export function hasRealBackTarget(navigationHistory: readonly string[]): boolean {
  if (navigationHistory.length <= 1) return false;
  const prev = navigationHistory[navigationHistory.length - 2];
  return prev !== 'splash';
}

// ---------- Login mini-app (F3, plan §7-F3) ----------

/**
 * Mensaje en español para un error del puente durante requestLogin.
 * Devuelve null cuando NO hay que mostrar nada (USER_CANCELLED:
 * el usuario cerró el diálogo nativo — no es un error).
 * Mapa de codes oficial: /docs/miniapps/sdk (errores por código,
 * message llega en el idioma del usuario — fijamos español).
 */
export function qvapayLoginErrorMessage(err: unknown): string | null {
  const code = (err as QvaPayBridgeError | null)?.code;
  switch (code) {
    case 'USER_CANCELLED':
      return null; // silencio: cancelar no es un error
    case 'NOT_ALLOWED':
      return 'QvaPay no autorizó el acceso a tu perfil. Revisa tu cuenta e inténtalo de nuevo.';
    case 'NETWORK':
      return 'Sin conexión con QvaPay. Revisa tu internet e inténtalo de nuevo.';
    case 'BUSY':
      return 'QvaPay está ocupado en este momento. Espera unos segundos e inténtalo de nuevo.';
    case 'INVALID_PARAMS':
    case 'UNKNOWN_METHOD':
    case 'FAILED':
    case 'INVOICE_APP_MISMATCH':
    default:
      return 'No se pudo completar el acceso con QvaPay. Inténtalo de nuevo.';
  }
}

// ---------- Pago mini-app (F4, plan §7-F4) ----------

/**
 * Mensaje en español para un error del puente durante
 * Q.payments.payInvoice. Devuelve null cuando NO hay que mostrar nada
 * (USER_CANCELLED: cerró la hoja de pago — no es un error).
 *
 * Codes de la doc oficial §Cobros: BUSY (otra hoja abierta),
 * USER_CANCELLED, NOT_ALLOWED (sin KYC — la app le enseña cómo
 * verificarse), FAILED (motivo concreto solo visible para el usuario:
 * saldo, límite, caducidad…), NETWORK. El motivo exacto no llega a la
 * mini-app a propósito (puede incluir datos de la cuenta).
 */
export function qvapayPaymentErrorMessage(err: unknown): string | null {
  const code = (err as QvaPayBridgeError | null)?.code;
  switch (code) {
    case 'USER_CANCELLED':
      return null; // silencio: cerrar la hoja de pago no es un error
    case 'NOT_ALLOWED':
      return 'QvaPay necesita tu identidad verificada (KYC) para pagar. Complétala desde tu cuenta de QvaPay e inténtalo de nuevo.';
    case 'BUSY':
      return 'Ya tienes una ventana de pago abierta en QvaPay. Termínala o ciérrala e inténtalo de nuevo.';
    case 'INVOICE_APP_MISMATCH':
      return 'La factura no corresponde a esta mini-app. Vuelve a intentarlo.';
    case 'NETWORK':
      return 'Sin conexión con QvaPay. Revisa tu internet e inténtalo de nuevo.';
    case 'INVALID_PARAMS':
    case 'UNKNOWN_METHOD':
    case 'FAILED':
    default:
      // FAILED: la app de QvaPay ya le mostró al usuario el motivo
      // concreto (saldo insuficiente, límite, factura caducada…)
      return 'El pago no se completó. Inténtalo de nuevo.';
  }
}
