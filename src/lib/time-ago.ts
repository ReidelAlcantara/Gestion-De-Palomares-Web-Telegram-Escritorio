// ============================================
// TIME-AGO (es) - Tiempo relativo para feeds
// ============================================
// Convierte una fecha (Date o ISO string) en un texto relativo en
// español: "hace instantes", "hace 12 min", "hace 3 h", "ayer",
// "anteayer", "hace 4 días" y, más allá de una semana, fecha absoluta
// ("el 3 nov" / "el 3 nov 2025" si el año difiere del actual).
//
// v4.3.0: lo consume la Actividad Reciente del Dashboard, que antes
// mostraba timestamps falsos ("Hace poco"/"Hoy"). `now` es parámetro
// para que los tests sean deterministas.
// ============================================

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function timeAgo(date: Date | string, now: Date = new Date()): string {
  const then = typeof date === 'string' ? new Date(date) : date;
  const ms = now.getTime() - then.getTime();

  // Fecha en el futuro (relojes desincronizados): mostrar fecha absoluta
  // en vez de un "-5 min" que confunde
  if (ms < 0 || Number.isNaN(ms)) {
    return `el ${then.getDate()} ${MESES[then.getMonth()]}${then.getFullYear() !== now.getFullYear() ? ` ${then.getFullYear()}` : ''}`;
  }

  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'hace instantes';
  if (minutes < 60) return `hace ${minutes} min`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;

  // Días de CALENDARIO (no de 24 h): "ayer" y "anteayer" dependen del
  // día que era, no de cuántas horas exactas pasaron
  const startOfNow = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfThen = new Date(then.getFullYear(), then.getMonth(), then.getDate());
  const calDays = Math.round((startOfNow.getTime() - startOfThen.getTime()) / 86_400_000);
  if (calDays === 1) return 'ayer';
  if (calDays === 2) return 'anteayer';

  const days = Math.floor(ms / 86_400_000);
  if (days < 7) return `hace ${days} ${days === 1 ? 'día' : 'días'}`;

  return `el ${then.getDate()} ${MESES[then.getMonth()]}${then.getFullYear() !== now.getFullYear() ? ` ${then.getFullYear()}` : ''}`;
}
