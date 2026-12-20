// ============================================
// CSV EXPORT — V5 Fase H «Telemetría e integraciones» (P7-3)
// ============================================
// Exportación CSV de palomas y capturas para hojas de cálculo (el
// nicho trabaja con Excel/LibreOffice: BOM UTF-8 para que el acento
// español se lea bien al doble clic, punto y coma como separador
// —convención de Excel en español— y escape estándar RFC 4180).
// PURO: mismas filas que sirven las rutas REST, reordenadas a
// columnas legibles; sin Prisma (las rutas pasan los rows ya
// consultados) para probarlo sin BD.
// ============================================

/** Registro genérico para el CSV: clave = encabezado de columna. */
export type CsvRow = Record<string, string | number | null | undefined>;

/**
 * Serializa rows a CSV con cabecera. Reglas (RFC 4180 adaptadas):
 *   - separador «;» y decimal con coma (Excel en español);
 *   - escape de «"» doblándola y envoltura del campo si contiene
 *     separador, comillas o salto de línea;
 *   - BOM UTF-8 al inicio (Excel reconoce el encoding solo con él).
 */
export function toCsv(headers: string[], rows: CsvRow[]): string {
  const escape = (value: string | number | null | undefined): string => {
    if (value === null || value === undefined) return '';
    let text = typeof value === 'number' ? numberToEs(value) : value;
    if (/[;"\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
    return text;
  };

  const lines = [headers.join(';')];
  for (const row of rows) {
    lines.push(headers.map((h) => escape(row[h])).join(';'));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

/** Números en convención española (coma decimal) para Excel es-ES. */
function numberToEs(value: number): string {
  if (!Number.isFinite(value)) return '';
  // Máximo 2 decimales: distancias/pesos/velocidades del nicho.
  return String(value).replace('.', ',');
}

// ============================================
// Columnas de las exportaciones (lo que el criador quiere ver)
// ============================================

export const PIGEON_CSV_HEADERS = [
  'Nombre', 'Anilla', 'Chip/RFID', 'Sexo', 'Rol', 'Color', 'Raza',
  'Nacimiento', 'Estado', 'Linaje', 'Ojo', 'Plumaje', 'Observaciones',
] as const;

export const CAPTURE_CSV_HEADERS = [
  'Fecha', 'Hora', 'Seductor', 'Capturada', 'Anilla capturada',
  'Jornada', 'Clima', 'Viento', 'Velocidad (m/min)', 'Rival', 'Observaciones',
] as const;
