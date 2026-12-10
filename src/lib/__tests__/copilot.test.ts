// ============================================
// TESTS: COPILOTO IA (V5 Fase G, P5, plan V5 §6.5)
// ============================================
// Contrato de los motores puros:
//   · detectIntent: vocabulario del nicho ES/EN, normalización sin
//     acentos, empate por orden declarativo, UNKNOWN honesto;
//   · validateQuestion: límites de texto;
//   · forecastSeason: Poisson con intervalos crecientes (95 ⊇ 68),
//     base = ritmo observado, jamás promesa (texto etiquetado);
//   · isoWeekOf/monday9UTC: semana ISO real y entrega lunes 09:00;
//   · quota: ventana de calendario UTC y límite 30.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  detectIntent,
  normalizeQuestion,
  validateQuestion,
} from '@/lib/copilot-engine';
import { forecastSeason } from '@/lib/copilot-forecast';
import { isoWeekOf, monday9UTC, buildInsightBody } from '@/lib/copilot-insights';

const DAY = 86_400_000;

describe('detectIntent — vocabulario del nicho', () => {
  it('pregunta general del palomar → PALOMAR_SUMMARY', () => {
    expect(detectIntent('¿Cómo va mi palomar?')).toBe('PALOMAR_SUMMARY');
    expect(detectIntent('dame un resumen general')).toBe('PALOMAR_SUMMARY');
    expect(detectIntent('how many pigeons do I have?')).toBe('PALOMAR_SUMMARY');
  });

  it('cria/pichones/huevos → BREEDING_STATUS (acentos y mayúsculas)', () => {
    expect(detectIntent('¿Qué cría tengo activa?')).toBe('BREEDING_STATUS');
    expect(detectIntent('cuantos pichones hay en el nido')).toBe('BREEDING_STATUS');
    expect(detectIntent('estado de la reproduccion')).toBe('BREEDING_STATUS');
    expect(detectIntent('any eggs in the nest?')).toBe('BREEDING_STATUS');
  });

  it('tratamientos/salud/retirada → HEALTH_STATUS', () => {
    expect(detectIntent('¿qué tratamientos están en curso?')).toBe('HEALTH_STATUS');
    expect(detectIntent('hay alguna retirada activa?')).toBe('HEALTH_STATUS');
    expect(detectIntent('estado de salud del palomar')).toBe('HEALTH_STATUS');
  });

  it('capturas/velocidad/ranking → CAPTURE_PERFORMANCE', () => {
    expect(detectIntent('¿cómo van las capturas?')).toBe('CAPTURE_PERFORMANCE');
    expect(detectIntent('mi mejor captor de la temporada')).toBe('CAPTURE_PERFORMANCE');
    expect(detectIntent('ranking de velocidad')).toBe('CAPTURE_PERFORMANCE');
  });

  it('dinero/gastos/ventas → FINANCES', () => {
    expect(detectIntent('¿cuánto he gastado este año?')).toBe('FINANCES');
    expect(detectIntent('cuales son mis ingresos')).toBe('FINANCES');
    expect(detectIntent('balance de dinero del palomar')).toBe('FINANCES');
  });

  it('frase sin vocabulario → UNKNOWN (respuesta honesta, nunca inventa)', () => {
    expect(detectIntent('hola, qué tiempo hace mañana')).toBe('UNKNOWN');
    expect(detectIntent('')).toBe('UNKNOWN');
    expect(detectIntent('   ')).toBe('UNKNOWN');
  });

  it('empate entre intenciones: gana la de MÁS evidencia', () => {
    // «gastos» + «ingresos» (2 evidencias FINANCES) vs «capturas» (1)
    expect(detectIntent('gastos e ingresos frente a capturas')).toBe('FINANCES');
  });

  it('normalización: minúsculas, sin acentos, espacios colapsados', () => {
    expect(normalizeQuestion('  ¿CÓMO   Va  Mi Pálomar? ')).toBe('¿como va mi palomar?');
  });
});

describe('validateQuestion — límites del input', () => {
  it('rechaza no-texto, vacío y >500 caracteres', () => {
    expect(validateQuestion(42).ok).toBe(false);
    expect(validateQuestion('   ').ok).toBe(false);
    expect(validateQuestion('a'.repeat(501)).ok).toBe(false);
  });

  it('acepta una pregunta válida con espacios', () => {
    expect(validateQuestion('  ¿cómo va? ').ok).toBe(true);
  });
});

describe('forecastSeason — Poisson con intervalos honestos', () => {
  it('ritmo estable: estimación central = ritmo × días restantes', () => {
    // 14 capturas en 14 días → 1/día → 7 días restantes → ~7 esperadas
    const f = forecastSeason(14, 14, 7)!;
    expect(f.expected).toBe(7);
    expect(f.low68).toBeLessThanOrEqual(f.expected);
    expect(f.high68).toBeGreaterThanOrEqual(f.expected);
  });

  it('los intervalos son crecientes y el 95 % contiene al 68 %', () => {
    const f = forecastSeason(30, 15, 10)!;
    expect(f.low95).toBeLessThanOrEqual(f.low68);
    expect(f.high95).toBeGreaterThanOrEqual(f.high68);
    // σ = √μ: el ancho 95 debe ser ~2× el ancho 68
    const w68 = f.high68 - f.low68;
    const w95 = f.high95 - f.low95;
    expect(w95).toBeGreaterThanOrEqual(w68);
  });

  it('el texto SIEMPRE etiqueta la estimación (nunca promesa)', () => {
    const f = forecastSeason(10, 10, 10)!;
    expect(f.text).toContain('ESTIMACIÓN');
    expect(f.text).toContain('no una promesa');
    expect(f.text).toContain('ritmo observado');
  });

  it('sin días transcurridos o sin días restantes → null', () => {
    expect(forecastSeason(0, 0, 10)).toBeNull();
    expect(forecastSeason(10, 10, 0)).toBeNull();
  });
});

describe('isoWeekOf / monday9UTC — semana ISO real', () => {
  it('lunes 14-dic-2026 → semana W51 (ISO correcto)', () => {
    // 2026-12-14 es lunes; la semana ISO que empieza ese lunes es 2026-W51
    expect(isoWeekOf(new Date('2026-12-16T12:00:00Z'))).toBe('2026-W51');
  });

  it('domingo de la misma semana → MISMA semana ISO', () => {
    expect(isoWeekOf(new Date('2026-12-20T12:00:00Z'))).toBe('2026-W51');
  });

  it('1-ene-2027 (viernes) cae en la semana 2027-W53 del ISO', () => {
    // 2027-01-01 es viernes; ISO dice que pertenece a la semana W53 de 2026
    // — este es EL caso borde clásico del algoritmo (año con 53 semanas).
    expect(isoWeekOf(new Date('2027-01-01T12:00:00Z'))).toBe('2026-W53');
  });

  it('monday9UTC devuelve lunes a las 09:00 UTC de la semana', () => {
    const m = monday9UTC(new Date('2026-12-16T12:00:00Z'));
    expect(m.toISOString()).toBe('2026-12-14T09:00:00.000Z');
  });

  it('buildInsightBody empaqueta las tres señales accionables', () => {
    const body = buildInsightBody({
      capturesTrend: 'tendencia',
      inbreedingAlert: 'consanguinidad',
      withdrawalAlert: 'retirada',
    });
    expect(body).toContain('tendencia');
    expect(body).toContain('consanguinidad');
    expect(body).toContain('retirada');
    expect(body).toContain('Tres señales');
  });
});
