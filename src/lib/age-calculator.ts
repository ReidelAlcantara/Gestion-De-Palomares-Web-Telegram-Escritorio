// ============================================
// CALCULADOR DE EDAD - PalomaGest
// Utilidades para calcular la edad de las palomas
// y condicionar el género de los roles según el sexo.
//
// Las edades se calculan dinámicamente a partir de la
// fecha de nacimiento y se muestran en la unidad más
// apropiada: días, semanas, meses o años.
//
// El acondicionamiento de género aplica la regla de
// la app donde roles como "Seductor(a)" se muestran
// como "Seductora" para hembras y "Seductor" para machos.
// ============================================

// ============================================
// Interfaz para el resultado del cálculo de edad
// ============================================
export interface AgeResult {
  // Valor numérico de la edad calculada
  value: number;
  // Unidad de medida en español: 'días', 'semanas', 'meses' o 'años'
  unit: string;
  // Representación en cadena: ej. "15 días", "3 meses"
  label: string;
}

// ============================================
// Calcula la edad de una paloma a partir de su
// fecha de nacimiento.
//
// Lógica de selección de unidad:
// - Menos de 7 días → días
// - Entre 7 y 30 días → semanas
// - Entre 30 y 365 días → meses (aproximación de 30 días/mes)
// - Más de 365 días → años
//
// @param birthDate - Fecha de nacimiento de la paloma
// @returns Objeto AgeResult con valor numérico, unidad y etiqueta formateada
// ============================================
export function calculateAge(birthDate: Date): AgeResult {
  const now = new Date();
  // Diferencia en milisegundos entre hoy y la fecha de nacimiento
  const diffMs = now.getTime() - birthDate.getTime();
  // Convertir a días enteros (redondeo hacia abajo)
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  // Selección de la unidad más apropiada según la edad
  if (diffDays < 7) {
    const value = Math.max(0, diffDays);
    return { value, unit: 'días', label: `${value} día${value !== 1 ? 's' : ''}` };
  }
  if (diffDays < 30) {
    // Calcular semanas completas
    const value = Math.floor(diffDays / 7);
    return { value, unit: 'semanas', label: `${value} semana${value !== 1 ? 's' : ''}` };
  }
  if (diffDays < 365) {
    // Calcular meses completos (aproximación de 30 días por mes)
    const value = Math.floor(diffDays / 30);
    return { value, unit: 'meses', label: `${value} mes${value !== 1 ? 'es' : ''}` };
  }
  // Para palomas de más de un año
  const value = Math.floor(diffDays / 365);
  return { value, unit: 'años', label: `${value} año${value !== 1 ? 's' : ''}` };
}

// ============================================
// Mapeo de Enums a Etiquetas Legibles (Base)
// ============================================
const ROLE_BASE_LABELS: Record<string, string> = {
  SEDUCTOR: 'Seductor',
  REPRODUCTOR: 'Reproductor',
  CORREDOR: 'Corredor',
  CAPTURE: 'Captura',
  CHICK: 'Pichón',
  UNDEFINED: 'Sin Definir',
};

// Roles que requieren acondicionamiento de género.
const GENDER_CONDITIONED_ROLES = [
  'SEDUCTOR',
  'REPRODUCTOR',
  'CORREDOR',
];

// ============================================
// Condiciona el género del rol según el sexo de la paloma.
// Los roles como "Seductor(a)" se muestran como:
// - "Seductora" si la paloma es hembra (FEMALE)
// - "Seductor" si la paloma es macho (MALE)
//
// También maneja roles que ya vienen condicionados:
// "Seductora" → "Seductor" si se cambia a macho.
//
// @param role - Nombre del rol actual de la paloma
// @param sex - Sexo de la paloma: 'MALE', 'FEMALE' o 'UNDEFINED'
// @returns Rol con el género condicionado apropiadamente
// ============================================
export function conditionRoleGender(role: string, sex: string): string {
  // Primero intentamos normalizar el rol a su valor Enum si viene como etiqueta
  let normRole = role;
  const reverseMap: Record<string, string> = {
    'Seductor': 'SEDUCTOR', 'Seductora': 'SEDUCTOR',
    'Reproductor': 'REPRODUCTOR', 'Reproductora': 'REPRODUCTOR',
    'Corredor': 'CORREDOR', 'Corredora': 'CORREDOR',
    'Captura': 'CAPTURE', 'Pichón': 'CHICK', 'Sin Definir': 'UNDEFINED'
  };
  
  if (reverseMap[role]) {
    normRole = reverseMap[role];
  }

  // Si el rol es un Enum condicionado
  if (GENDER_CONDITIONED_ROLES.includes(normRole)) {
    const baseLabel = ROLE_BASE_LABELS[normRole];
    if (sex === 'FEMALE') {
      return `${baseLabel}a`;
    }
    return baseLabel;
  }

  // Devolver etiqueta legible para roles no condicionados
  return ROLE_BASE_LABELS[normRole] || role;
}

// ============================================
// Obtiene el color CSS asociado a un rol de paloma.
// Basado en la paleta de colores semánticos definida
// en las directrices de diseño de la app.
//
// @param role - Nombre del rol de la paloma
// @returns Clase Tailwind/CSS para el color del rol
// ============================================
export function getRoleColor(role: string): string {
  const roleLower = role.toLowerCase();
  if (roleLower.includes('seduct')) return 'bg-role-seductora text-white';
  if (roleLower.includes('reproduc')) return 'bg-role-reproductor text-white';
  if (roleLower.includes('corredor')) return 'bg-role-corredor text-white';
  if (roleLower.includes('capture') || roleLower.includes('captura')) return 'bg-role-captura text-white';
  if (roleLower.includes('chick') || roleLower.includes('pichón') || roleLower.includes('pichon')) return 'bg-role-pichon text-white';
  return 'bg-role-sin-definir text-white';
}

// ============================================
// Traduce el tipo de baja a un texto legible en español
// para mostrar en la interfaz de usuario.
//
// @param bajaType - Tipo de baja: 'DEATH', 'LOSS' o 'SALE'
// @returns Texto descriptivo en español
// ============================================
export function getBajaTypeLabel(bajaType: string | null): string {
  switch (bajaType) {
    case 'DEATH': return 'Fallecimiento';
    case 'LOSS': return 'Pérdida';
    case 'SALE': return 'Venta';
    default: return 'Desconocido';
  }
}

// ============================================
// Traduce el sexo de la paloma a un texto legible
// en español y con emoji representativo.
//
// @param sex - Sexo de la paloma: 'MALE', 'FEMALE' o 'UNDEFINED'
// @returns Texto con emoji: '♂ Macho', '♀ Hembra' o '? Sin definir'
// ============================================
export function getSexLabel(sex: string): string {
  switch (sex) {
    case 'MALE': return '♂ Macho';
    case 'FEMALE': return '♀ Hembra';
    default: return '? Sin definir';
  }
}
