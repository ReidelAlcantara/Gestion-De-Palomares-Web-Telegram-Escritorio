// ============================================
// TESTS: disclaimer veterinario por CONTRATO (plan fase 4 §B2, ítem 4)
// ============================================
// El informe §7 (ítem 4) exige que el aviso no dependa de que el
// consumidor del catálogo recuerde pintarlo. Tres niveles:
//   1. CONTRATO: GET /api/treatments/medical-knowledge responde
//      `disclaimer` no vacío, con mención explícita a veterinario, e
//      idéntico a la constante única (medical-disclaimer.ts).
//   2. DECISIÓN PURA: resolveMedicalDisclaimer — el texto del servidor
//      gana cuando llega válido; cualquier otra cosa (offline, sin campo,
//      vacío, de otro tipo) mantiene el respaldo local, que es la MISMA
//      constante: el aviso jamás desaparece ni diverge.
//   3. WIRING del formulario (contrato estático, sin montar el dialog):
//      AddTreatmentForm importa la constante como respaldo, actualiza el
//      texto desde k.disclaimer del servidor y renderiza el estado — ya
//      no vive texto quemado del aviso en el componente.
// ============================================
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MEDICAL_DISCLAIMER, resolveMedicalDisclaimer } from '@/lib/medical-disclaimer';
import { GET } from '@/app/api/treatments/medical-knowledge/route';

describe('CONTRATO /api/treatments/medical-knowledge (plan fase 4 §B2, ítem 4)', () => {
  it('responde disclaimer no vacío con mención explícita a veterinario', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(typeof body.disclaimer).toBe('string');
    expect(body.disclaimer.trim().length).toBeGreaterThan(0);
    // Mención explícita a veterinario (el aviso orientativo que el
    // informe pide ver por contrato, no solo en la UI).
    expect(body.disclaimer.toLowerCase()).toContain('veterinario');
    expect(body.disclaimer.toLowerCase()).toContain('diagnóstico');
  });

  it('el disclaimer servido ES la constante única (fuente única de verdad)', async () => {
    const res = await GET();
    const body = await res.json();
    // Si esto rompe, alguien editó el texto por fuera de
    // medical-disclaimer.ts — el formulario y el contrato divergieron.
    expect(body.disclaimer).toBe(MEDICAL_DISCLAIMER);
  });

  it('la constante conservan los términos clave del aviso (regresión de redacción)', () => {
    const t = MEDICAL_DISCLAIMER.toLowerCase();
    expect(t).toContain('orientativ');
    expect(t).toContain('veterinario');
    expect(t).toContain('prescripción');
    expect(t).toContain('especialista');
  });
});

describe('resolveMedicalDisclaimer — decisión del respaldo (función pura del formulario)', () => {
  it('el texto válido del servidor gana (fuente única)', () => {
    expect(resolveMedicalDisclaimer('Aviso del servidor')).toBe('Aviso del servidor');
  });

  it('respuesta sin campo (undefined/null) mantiene el respaldo local', () => {
    expect(resolveMedicalDisclaimer(undefined)).toBe(MEDICAL_DISCLAIMER);
    expect(resolveMedicalDisclaimer(null)).toBe(MEDICAL_DISCLAIMER);
  });

  it('campo vacío o de otro tipo NO silencia el aviso (fail-safe)', () => {
    expect(resolveMedicalDisclaimer('')).toBe(MEDICAL_DISCLAIMER);
    expect(resolveMedicalDisclaimer('   \n\t ')).toBe(MEDICAL_DISCLAIMER);
    expect(resolveMedicalDisclaimer(42)).toBe(MEDICAL_DISCLAIMER);
    expect(resolveMedicalDisclaimer({ texto: 'objeto' })).toBe(MEDICAL_DISCLAIMER);
  });
});

describe('WIRING AddTreatmentForm — el formulario muestra el texto del servidor (contrato estático)', () => {
  // Montar el dialog completo exige mockear catálogos/sync/sonner/navegación;
  // la decisión ya está probada como función pura arriba. El wiring se
  // verifica estáticamente (patrón de los tests de wiring del repo): si el
  // cable se suelta (texto quemado de vuelta, sin import, sin render del
  // estado), este test falla y señala exactamente qué perdimos.
  const form = readFileSync(
    join(import.meta.dirname, '..', '..', 'components', 'treatment', 'AddTreatmentForm.tsx'),
    'utf8',
  );

  it('importa la constante única y la usa como estado inicial (respaldo local)', () => {
    expect(form).toContain("from '@/lib/medical-disclaimer'");
    expect(form).toContain('MEDICAL_DISCLAIMER');
    // Estado inicial = constante (no texto quemado nuevo).
    expect(form).toContain('useState(MEDICAL_DISCLAIMER)');
  });

  it('actualiza el texto desde k.disclaimer (el contrato del servidor)', () => {
    expect(form).toContain('setDisclaimerText(resolveMedicalDisclaimer(k.disclaimer))');
  });

  it('renderiza el estado, no una redacción quemada del aviso', () => {
    expect(form).toContain('{disclaimerText}');
    // El texto quemado heredado de v4.9.0 ya NO vive en el componente.
    expect(form).not.toContain('ℹ️ El catálogo de enfermedades y medicamentos es orientativo');
  });
});
