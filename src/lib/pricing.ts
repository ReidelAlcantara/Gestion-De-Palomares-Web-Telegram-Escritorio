// ============================================
// PRECIOS DEL PLAN PRO - PalomaGest v4.24.0
// ============================================
// Fuente única de la monetización (directriz del dueño, 02-12-2026):
// «1 QUSD, el equivalente en stars de telegram y 500 cup en el modo
// manual, todo por un año».
//
//   Plataforma      | Precio        | Criterio de equivalencia
//   ----------------+---------------+--------------------------------
//   QvaPay          | 1.00 qUSD     | qUSD es 1:1 con USD por diseño
//   Telegram Stars  | 50 ⭐         | compra in-app 100 ⭐ ≈ $1.99 →
//                   |               | 50 ⭐ ≈ $0.995 ≈ 1 USD (lo que
//                   |               | PAGA el usuario en Telegram)
//   Manual (Cuba)   | 500 CUP/año   | tarifa fija del dueño (tasa
//                   |               | informal ≈ 250 CUP/USD)
//
// Todos los importes son ANUALES (365 días de licencia).
//
// MANUAL_PAYMENT_PRICE_CUP sigue siendo una env de Vercel (el dueño
// puede ajustarla al cambio sin deploy); PRO_PRICE_CUP aquí es el
// DEFAULT cuando la env no está configurada (desde v4.24.0: 500).
//
// HISTORIAL DE PRECIOS (contabilidad, F9): la era 4-qUSD/200⭐/1000-CUP
// corrió del 27-11 (v4.8.0) al 02-12 (v4.24.0). Los cobros quedaron
// congelados con su importe real en qvapay_charges (v4.23.0) y el
// export mensual reconstruye los previos con el precio VIGENTE DE
// ENTONCES (ver scripts/qvapay-postlaunch.mjs → HISTORICO).
//
// VENTANA DE TRANSICIÓN: las facturas creadas ANTES de este cambio se
// emitieron a 4 qUSD / 200 ⭐ y caducan a las 24 h — un pago tardío con
// el precio viejo llegando justo después del deploy debe activar la
// licencia igual (cobrarle al usuario y no entregar sería lo
// inaceptable). Los webhooks aceptan el precio legacy durante 30 días;
// las facturas NUEVAS que crea la app ya salen al precio vigente y
// nadie puede obligarnos a emitir facturas al precio viejo, así que
// aceptar {1, 4} no abre puerta a payloads manipulados (la firma sigue
// validándose en ambos webhooks).
// ============================================

/** Precio de referencia del plan Pro anual en USD. */
export const PRO_PRICE_USD = 1;

/** Precio del plan Pro anual en QvaPay (qUSD, 1:1 con USD). */
export const PRO_PRICE_QUSD = 1.0;

/**
 * Precio del plan Pro anual en Telegram Stars. 50 ⭐ ≈ 1 USD al
 * precio de compra in-app (100 ⭐ = $1.99). Nota: la conversión de
 * devolución (Fragment) es menor, pero el criterio del dueño es lo
 * que paga el usuario en Telegram.
 */
export const PRO_PRICE_STARS = 50;

/** Precio del plan Pro anual del pago manual (transferencia en CUP). */
export const PRO_PRICE_CUP = 500;

/** Duración de la licencia Pro activada por cualquier vía de pago. */
export const PRO_LICENSE_DAYS = 365;

// ============================================
// Ventana de transición (precios de la era 4-qUSD)
// ============================================

/** Precios ANTERIORES (directriz 27-11-2026, vigentes hasta el 02-12). */
export const LEGACY_PRO_PRICE_QUSD = 4.0;
export const LEGACY_PRO_PRICE_STARS = 200;
export const LEGACY_PRO_PRICE_CUP = 1000;

/**
 * Fin de la ventana legacy: 30 días desde el cambio de precio (las
 * facturas en vuelo caducan a las 24 h; el margen cubre reintentos
 * tardíos del webhook y pagos que el usuario tenía abiertos).
 */
export const LEGACY_PRICE_UNTIL = '2027-01-02T00:00:00.000Z';

/** ¿Sigue abierta la ventana de transición? (inyectable para tests). */
export function isLegacyPriceWindowActive(now: Date = new Date()): boolean {
  return now.getTime() < Date.parse(LEGACY_PRICE_UNTIL);
}

/**
 * Importes de factura QvaPay que activan licencia: el precio vigente y,
 * durante la ventana de transición, también el legacy. La validación
 * del webhook y de la consulta de factura aceptan exactamente estos
 * valores (comparación exacta por decimales — ver webhooks).
 */
export function acceptedProPricesQusd(now: Date = new Date()): number[] {
  return isLegacyPriceWindowActive(now)
    ? [PRO_PRICE_QUSD, LEGACY_PRO_PRICE_QUSD]
    : [PRO_PRICE_QUSD];
}

/**
 * Importes de factura Telegram Stars (XTR) que activan licencia: el
 * precio vigente y, durante la ventana de transición, también el
 * legacy (facturas emitidas por el bot antes del cambio, aún pagaderas
 * en el chat).
 */
export function acceptedProPricesStars(now: Date = new Date()): number[] {
  return isLegacyPriceWindowActive(now)
    ? [PRO_PRICE_STARS, LEGACY_PRO_PRICE_STARS]
    : [PRO_PRICE_STARS];
}
