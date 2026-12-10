// ============================================
// COPILOTO IA — PRONÓSTICO DE TEMPORADA (V5 Fase G, P5-5, plan V5 §6.5)
// ============================================
// «Proyección estadística con intervalos y etiquetado explícito de
// estimación, NUNCA promesa de resultados».
//
// Motor puro: proyección de Poisson para el CONTEO de capturas
// restantes de la temporada (conteos son no negativos y la varianza
// crece con la media — modelo clásico de eventos), con intervalo del
// 68 % (±1σ) y 95 % (±2σ) etiquetados como ESTIMACIÓN. La tasa base
// es la media diaria observada HASTA HOY en la temporada real del
// usuario — cero números inventados.
// ============================================

/** Resultado del pronóstico (todo etiquetado como estimación). */
export interface SeasonForecast {
  /** Estimación central de capturas restantes hasta el cierre. */
  expected: number;
  /** Intervalo 68 % (±1σ, redondeado a enteros no negativos). */
  low68: number;
  high68: number;
  /** Intervalo 95 % (±2σ). */
  low95: number;
  high95: number;
  /** Días restantes de temporada (0 si ya cerró). */
  daysRemaining: number;
  /** Texto del pronóstico con etiquetado explícito de ESTIMACIÓN. */
  text: string;
}

/**
 * Calcula el pronóstico de la temporada: recibe las capturas ACUMULADAS
 * hasta hoy, el total de días transcurridos de temporada y los días
 * que faltan (los calcula la ruta sobre la Season real del usuario).
 * Puro y testeable: nada de BD ni fechas del sistema aquí dentro.
 */
export function forecastSeason(
  capturesSoFar: number,
  daysElapsed: number,
  daysRemaining: number
): SeasonForecast | null {
  if (daysElapsed <= 0 || daysRemaining <= 0) return null;

  // Tasa diaria observada (media de Poisson) — la base de TODO
  const lambdaPerDay = capturesSoFar / daysElapsed;

  // Proyección a la ventana restante: media λ·d con σ=√(λ·d)
  const mu = lambdaPerDay * daysRemaining;
  const sigma = Math.sqrt(Math.max(mu, 0));

  const round = (n: number) => Math.max(0, Math.round(n));
  const low68 = round(mu - sigma), high68 = round(mu + sigma);
  const low95 = round(mu - 2 * sigma), high95 = round(mu + 2 * sigma);
  const expected = round(mu);

  const text = [
    `📅 Pronóstico de temporada (ESTIMACIÓN estadística, no una promesa):`,
    `· Capturas hasta hoy: ${capturesSoFar} en ${daysElapsed} días → ritmo observado de ${(lambdaPerDay * 7).toFixed(1)} por semana.`,
    `· Días restantes: ${daysRemaining}.`,
    `· Estimación central: ${expected} capturas más — intervalo probable (68 %): entre ${low68} y ${high68}; margen amplio (95 %): entre ${low95} y ${high95}.`,
    `· El ritmo puede variar con clima, jornadas y estado del equipo — revisa la proyección cada semana.`,
  ].join('\n');

  return {
    expected, low68, high68, low95, high95, daysRemaining, text,
  };
}
