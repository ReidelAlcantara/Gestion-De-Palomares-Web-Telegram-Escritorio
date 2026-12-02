// ============================================
// TEST - v4.24.0: nuevos precios Pro + ventana de transición legacy
// ============================================
// Directriz del dueño (02-12-2026): «1 QUSD, el equivalente en stars de
// telegram y 500 cup en el modo manual, todo por un año».
//
// La parte delicada NO es el precio nuevo — es la TRANSICIÓN: las
// facturas creadas antes del cambio salieron a 4 qUSD / 200 ⭐ y
// caducan a las 24 h; un pago tardío llegando justo después del deploy
// con el precio VIEJO debe activar la licencia igual (cobrar y no
// entregar es lo inaceptable). Los webhooks aceptan exactamente los
// importes de acceptedProPricesQusd()/acceptedProPricesStars() — estos
// tests fijan ese contrato para las dos eras.
// ============================================
import { describe, it, expect } from 'vitest';
import {
  PRO_PRICE_USD,
  PRO_PRICE_QUSD,
  PRO_PRICE_STARS,
  PRO_PRICE_CUP,
  LEGACY_PRO_PRICE_QUSD,
  LEGACY_PRO_PRICE_STARS,
  LEGACY_PRO_PRICE_CUP,
  LEGACY_PRICE_UNTIL,
  isLegacyPriceWindowActive,
  acceptedProPricesQusd,
  acceptedProPricesStars,
} from '@/lib/pricing';

describe('v4.24.0: precios nuevos del plan Pro anual', () => {
  it('ancla de la directriz: 1 USD / 1 qUSD / 50 ⭐ / 500 CUP', () => {
    expect(PRO_PRICE_USD).toBe(1);
    expect(PRO_PRICE_QUSD).toBe(1.0);
    // 50 ⭐ ≈ 0.995 USD al precio de compra in-app (100 ⭐ = $1.99)
    expect(PRO_PRICE_STARS).toBe(50);
    expect(PRO_PRICE_CUP).toBe(500);
  });

  it('los legacy quedan documentados para la reconstrucción contable', () => {
    // Era v4.8.0 (27-11) → v4.24.0 (02-12): el export mensual reconstruye
    // los cobros previos a v4.23.0 con estos valores
    expect(LEGACY_PRO_PRICE_QUSD).toBe(4.0);
    expect(LEGACY_PRO_PRICE_STARS).toBe(200);
    expect(LEGACY_PRO_PRICE_CUP).toBe(1000);
  });
});

describe('v4.24.0: ventana de transición del cambio de precio', () => {
  const DENTRO = new Date('2026-12-15T12:00:00.000Z'); // < LEGACY_PRICE_UNTIL
  const FUERA = new Date('2027-06-01T00:00:00.000Z'); // > LEGACY_PRICE_UNTIL

  it('la ventana cierra el 2027-01-02 (30 días desde el cambio)', () => {
    expect(Date.parse(LEGACY_PRICE_UNTIL)).toBeGreaterThan(
      Date.parse('2026-12-02T00:00:00.000Z')
    );
    expect(isLegacyPriceWindowActive(DENTRO)).toBe(true);
    expect(isLegacyPriceWindowActive(FUERA)).toBe(false);
    // el borde exacto: en el instante de cierre ya NO está activa
    expect(isLegacyPriceWindowActive(new Date(LEGACY_PRICE_UNTIL))).toBe(false);
  });

  it('QvaPay: dentro de la ventana acepta 1 y 4 qUSD; fuera SOLO 1', () => {
    expect(acceptedProPricesQusd(DENTRO).sort()).toEqual([1, 4]);
    expect(acceptedProPricesQusd(FUERA)).toEqual([1]);
    // un importe ajeno a las dos eras nunca está en la lista
    expect(acceptedProPricesQusd(DENTRO)).not.toContain(2);
  });

  it('Stars: dentro de la ventana acepta 50 y 200 ⭐; fuera SOLO 50', () => {
    expect(acceptedProPricesStars(DENTRO).sort((a, b) => a - b)).toEqual([50, 200]);
    expect(acceptedProPricesStars(FUERA)).toEqual([50]);
  });

  it('los precios vigentes SIEMPRE están aceptados (incluso en el borde)', () => {
    // sin importar la fecha, el precio vigente nunca deja de activar
    for (const now of [DENTRO, FUERA, new Date(LEGACY_PRICE_UNTIL)]) {
      expect(acceptedProPricesQusd(now)).toContain(PRO_PRICE_QUSD);
      expect(acceptedProPricesStars(now)).toContain(PRO_PRICE_STARS);
    }
  });
});
