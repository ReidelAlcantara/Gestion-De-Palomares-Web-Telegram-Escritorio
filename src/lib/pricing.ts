// ============================================
// PRECIOS DEL PLAN PRO - PalomaGest v4.8.0
// ============================================
// Fuente única de la monetización (directriz del dueño, 27-11-2026):
// «el nivel pro debe costar 4 usd, al cambio en cada plataforma: el
// equivalente de 4 usd en QUSD en qvapay, el equivalente a stars en
// telegram y el manual el precio que el bot le presentará al usuario
// será 1000 CUP año».
//
//   Plataforma      | Precio        | Criterio de equivalencia
//   ----------------+---------------+--------------------------------
//   QvaPay          | 4.00 qUSD     | qUSD es 1:1 con USD por diseño
//   Telegram Stars  | 200 ⭐        | compra in-app 100 ⭐ ≈ $1.99 →
//                   |               | 200 ⭐ ≈ $3.98 ≈ 4 USD (lo que
//                   |               | PAGA el usuario en Telegram)
//   Manual (Cuba)   | 1000 CUP/año  | tarifa fija del dueño (tasa
//                   |               | informal ≈ 250 CUP/USD)
//
// Todos los importes son ANUALES (365 días de licencia).
//
// MANUAL_PAYMENT_PRICE_CUP sigue siendo una env de Vercel (el dueño
// puede ajustarla al cambio sin deploy); PRO_PRICE_CUP aquí es el
// DEFAULT cuando la env no está configurada (desde v4.8.0: 1000).
// ============================================

/** Precio de referencia del plan Pro anual en USD. */
export const PRO_PRICE_USD = 4;

/** Precio del plan Pro anual en QvaPay (qUSD, 1:1 con USD). */
export const PRO_PRICE_QUSD = 4.0;

/**
 * Precio del plan Pro anual en Telegram Stars. 200 ⭐ ≈ 4 USD al
 * precio de compra in-app (100 ⭐ = $1.99). Nota: la conversión de
 * devolución (Fragment) es menor (~$0.013/⭐), pero el criterio del
 * dueño es lo que paga el usuario en Telegram.
 */
export const PRO_PRICE_STARS = 200;

/** Precio del plan Pro anual del pago manual (transferencia en CUP). */
export const PRO_PRICE_CUP = 1000;

/** Duración de la licencia Pro activada por cualquier vía de pago. */
export const PRO_LICENSE_DAYS = 365;
