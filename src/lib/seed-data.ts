// ============================================
// DATOS INICIALES (SEED) - PalomaGest
// ============================================
// Constantes compartidas entre /api/seed (servidor) y el OnboardingWizard
// (cliente, Fase C1: siembra offline encolando ops de catálogo). Una sola
// fuente de verdad para los valores base de las listas configurables.
// ============================================

export interface SeedItem {
  value: string;
  sortOrder: number;
}

// Enfermedades comunes de palomas (sección 8 del AGENTS.md)
export const SEED_DISEASES: SeedItem[] = [
  { value: 'Tricomoniasis (Moquillo)', sortOrder: 0 },
  { value: 'Coccidiosis', sortOrder: 1 },
  { value: 'Infecciones Respiratorias (Ornitosis/Micoplasmosis)', sortOrder: 2 },
  { value: 'Parasitosis Interna (Lombrices)', sortOrder: 3 },
  { value: 'Salmonelosis (Paratifosis)', sortOrder: 4 },
  { value: 'Adenovirosis (Enfermedad del Pichón)', sortOrder: 5 },
  { value: 'Paramixovirosis (Newcastle)', sortOrder: 6 },
  { value: 'Viruela Aviar (Viruela)', sortOrder: 7 },
  { value: 'Infecciones Fúngicas (Candidiasis)', sortOrder: 8 },
];

// Medicamentos para tratamiento (sección 8 del AGENTS.md)
export const SEED_MEDICATIONS: SeedItem[] = [
  { value: 'Metronidazol', sortOrder: 0 },
  { value: 'Sulfonamidas', sortOrder: 1 },
  { value: 'Toltrazuril', sortOrder: 2 },
  { value: 'Enrofloxacino', sortOrder: 3 },
  { value: 'Doxiciclina', sortOrder: 4 },
  { value: 'Ivermectina', sortOrder: 5 },
  { value: 'Albendazol', sortOrder: 6 },
  { value: 'Baytril', sortOrder: 7 },
  { value: 'Nistatina', sortOrder: 8 },
  { value: 'Electrolitos', sortOrder: 9 },
  { value: 'Probióticos', sortOrder: 10 },
];

// Colores predeterminados de palomas
export const SEED_COLORS: SeedItem[] = [
  { value: 'Blanco', sortOrder: 0 },
  { value: 'Negro', sortOrder: 1 },
  { value: 'Rojo', sortOrder: 2 },
  { value: 'Castaño', sortOrder: 3 },
  { value: 'Gris', sortOrder: 4 },
  { value: 'Azul', sortOrder: 5 },
  { value: 'Plata', sortOrder: 6 },
  { value: 'Cremoso', sortOrder: 7 },
  { value: 'Moyo', sortOrder: 8 },
  { value: 'Jade', sortOrder: 9 },
  { value: 'Lorito', sortOrder: 10 },
  { value: 'Moteado', sortOrder: 11 },
];

// Razas predeterminadas de palomas
export const SEED_BREEDS: SeedItem[] = [
  { value: 'Racer', sortOrder: 0 },
  { value: 'Colombo', sortOrder: 1 },
  { value: 'Mensajero', sortOrder: 2 },
  { value: 'Deportivo', sortOrder: 3 },
  { value: 'Buchón', sortOrder: 4 },
  { value: 'Jakobin', sortOrder: 5 },
  { value: 'Modena', sortOrder: 6 },
  { value: 'Lahore', sortOrder: 7 },
];

// Condiciones climáticas predeterminadas
export const SEED_WEATHER: SeedItem[] = [
  { value: 'Soleado', sortOrder: 0 },
  { value: 'Nublado', sortOrder: 1 },
  { value: 'Lluvioso', sortOrder: 2 },
  { value: 'Ventoso', sortOrder: 3 },
  { value: 'Nublado con lluvia', sortOrder: 4 },
  { value: 'Despejado', sortOrder: 5 },
  { value: 'Fresco', sortOrder: 6 },
  { value: 'Cálido', sortOrder: 7 },
];

// Categorías de artículos predeterminadas
export const SEED_CATEGORIES: SeedItem[] = [
  { value: 'Alimento', sortOrder: 0 },
  { value: 'Medicamento', sortOrder: 1 },
  { value: 'Accesorio', sortOrder: 2 },
  { value: 'Jaula', sortOrder: 3 },
  { value: 'Bebedero', sortOrder: 4 },
  { value: 'Comedero', sortOrder: 5 },
  { value: 'Otro', sortOrder: 6 },
];

// Frecuencias de administración de tratamientos
export const SEED_FREQUENCIES: SeedItem[] = [
  { value: 'Diario', sortOrder: 0 },
  { value: 'Cada 12 horas', sortOrder: 1 },
  { value: 'Cada 8 horas', sortOrder: 2 },
  { value: 'Cada 24 horas', sortOrder: 3 },
  { value: 'Semanal', sortOrder: 4 },
  { value: 'Quincenal', sortOrder: 5 },
];

// Listas base completas para la siembra (claves cortas del cliente)
export const SEED_BASE_LISTS: Record<string, SeedItem[]> = {
  diseases: SEED_DISEASES,
  medications: SEED_MEDICATIONS,
  colors: SEED_COLORS,
  breeds: SEED_BREEDS,
  weather: SEED_WEATHER,
  categories: SEED_CATEGORIES,
  frequencies: SEED_FREQUENCIES,
};
