// ============================================
// VADEMECUM AMPLIADO V5 FASE C (P2-5 + P2-2, plan V5 §6.2)
// ============================================
// Biblioteca médica VERSIONADA del producto — una sola fuente de verdad
// para la ficha de enfermedades (con prevención y guía por temporada) y
// para el catálogo de medicamentos CON DÍAS DE RETIRADA.
//
// Por qué versión: el contrato de /api/treatments/medical-knowledge
// ya existía con 9 enfermedades y 14 medicamentos; la Fase C lo AMPLÍA
// (no lo rompe: los campos viejos se mantienen, los nuevos se agregan).
// VADEMECUM_VERSION viaja en la respuesta para que el cliente sepa
// qué revisiones del catálogo ya vio (futuras siembras de listas).
//
// RETIRADA — fuente de los valores por defecto:
//   · Antimicrobianos: 10 días — recomendación para la mayoría de los
//     antimicrobianos en palomas de carrera (Zwijnenberg, 1992,
//     «Evaluation of antibiotics for racing pigeons», Países Bajos;
//     PubMed 1487835), criterio adoptado por federaciones de
//     colombofilia para evitar positivos en controles antidopaje.
//   · Antiparasitarios: 7 días; antiprotozoarios orales: 5–10 días —
//     práctica habitual del sector colombófilo durante y tras el
//     tratamiento. Son valores ORIENTATIVOS: el aviso veterinario del
//     contrato sigue vigente y el usuario puede ajustarlos por
//     tratamiento (su federación manda).
//   · Soporte (electrolitos, probióticos, vitaminas): 0 días.
// ============================================

/** Versión del vademécum (bump cuando cambia el contenido del catálogo). */
export const VADEMECUM_VERSION = 2;

// ============================================
// FICHAS DE ENFERMEDAD (P2-5: prevención + guía por temporada)
// ============================================
export interface DiseaseFicha {
  name: string;
  cause: string;
  symptoms: string;
  treatment: string;
  /** Prevención de manejo (texto orientativo para el criador). */
  prevention: string;
  /** Guía por temporada: cuándo conviene actuar de forma preventiva. */
  season: string;
}

export const DISEASES_LIBRARY: DiseaseFicha[] = [
  {
    name: 'Tricomoniasis (Moquillo)',
    cause: 'Trichomonas gallinae',
    symptoms: 'Placas amarillentas en garganta, dificultad para tragar, pérdida de peso',
    treatment: 'Metronidazol (Flagyl)',
    prevention: 'Higiene de bebederos (el parásito vive en el agua), revisar gargantas en cuarentena antes de juntar reproductores',
    season: 'Todo el año; acentuar en cría y pre-temporada de carreras',
  },
  {
    name: 'Coccidiosis',
    cause: 'Eimeria spp.',
    symptoms: 'Diarrea, pérdida de peso, letargo',
    treatment: 'Sulfonamidas, Toltrazuril',
    prevention: 'Suelo seco y limpio, evitar humedad en la rejilla, rotar bebederos y desinfectar con productos activos contra ooquistes',
    season: 'Preferente en primavera-verano (calor y humedad)',
  },
  {
    name: 'Infecciones Respiratorias (Ornitosis/Micoplasmosis)',
    cause: 'Chlamydia y Mycoplasma (bacterias)',
    symptoms: 'Estornudos, secreción nasal, dificultad respiratoria',
    treatment: 'Enrofloxacino, Doxiciclina, Tilmicosina',
    prevention: 'Ventilación sin corrientes, evitar sobrepoblación, cuarentena de ejemplares nuevos',
    season: 'Otoño-invierno (ambientes cerrados) y pre-temporada',
  },
  {
    name: 'Parasitosis Interna (Lombrices)',
    cause: 'Ascaridia, Capillaria',
    symptoms: 'Pérdida de peso, diarrea',
    treatment: 'Ivermectina, Albendazol, Levamisol',
    prevention: 'Desparasitación programada pre-temporada y post-cría, suelo limpio y sin restos de alimento en el piso',
    season: 'Pre-temporada y al final de la cría (dos momentos fijos)',
  },
  {
    name: 'Salmonelosis (Paratifosis)',
    cause: 'Salmonella',
    symptoms: 'Diarrea, hinchazón articular, signos nerviosos',
    treatment: 'Enrofloxacino, Baytril',
    prevention: 'Agua y alimento limpios, control de roedores (vectores), vacunación en zonas de alta presión',
    season: 'Todo el año; vigilar tras eventos de mezcla de aves',
  },
  {
    name: 'Adenovirosis (Enfermedad del Pichón)',
    cause: 'Adenovirus',
    symptoms: 'Vómitos, diarrea en pichones',
    treatment: 'Cuidados de soporte, electrolitos, probióticos',
    prevention: 'Higiene del nido, no mezclar pichones de distintos orígenes, soporte digestivo temprano',
    season: 'Primavera-verano (etapa de pichones en nido)',
  },
  {
    name: 'Paramixovirosis (Newcastle)',
    cause: 'Paramixovirus',
    symptoms: 'Cuello torcido, signos nerviosos, diarrea',
    treatment: 'Prevención: Vacunación',
    prevention: 'Vacunación anual de todo el palomar (incluye reproductores) antes de la temporada',
    season: 'Pre-temporada: vacunar al palomar completo cada año',
  },
  {
    name: 'Viruela Aviar (Viruela)',
    cause: 'Avipoxvirus',
    symptoms: 'Lesiones cutáneas, costras alrededor del pico y ojos',
    treatment: 'Cuidados de soporte',
    prevention: 'Control de mosquitos (vectores), vacunación donde la enfermedad es endémica',
    season: 'Época de mosquitos (primavera-verano según región)',
  },
  {
    name: 'Infecciones Fúngicas (Candidiasis)',
    cause: 'Candida spp.',
    symptoms: 'Placas blancas en boca, dificultad para alimentarse',
    treatment: 'Nistatina',
    prevention: 'Evitar antibióticos prolongados sin indicación, higiene de comederos y bebederos',
    season: 'Todo el año; vigilancia tras tratamientos antibióticos largos',
  },
  {
    name: 'Colibacilosis',
    cause: 'Escherichia coli',
    symptoms: 'Diarrea, pérdida de condición, infecciones secundarias',
    treatment: 'Enrofloxacino, Doxiciclina (según sensibilidad)',
    prevention: 'Higiene del agua (es la vía principal), evitar estrés por calor y sobrepoblación',
    season: 'Verano (agua tibia) y periodos de estrés por transportes',
  },
  {
    name: 'Hexamitiasis',
    cause: 'Hexamita columbae',
    symptoms: 'Diarrea acuosa, pérdida de peso, plumaje despeinado',
    treatment: 'Metronidazol (Flagyl)',
    prevention: 'Bebederos limpios, cuarentena de aves nuevas con control coprológico',
    season: 'Cría y pre-temporada (mismos momentos que tricomoniasis)',
  },
  {
    name: 'Aspergilosis',
    cause: 'Aspergillus (hongos del ambiente)',
    symptoms: 'Respiración difícil, jadeo, pérdida de peso crónica',
    treatment: 'Sin tratamiento eficaz consolidado: prevención y soporte',
    prevention: 'Alimento sin humedad ni moho, cama seca, ventilación del palomar',
    season: 'Otoño-invierno (alimento y cama húmedos)',
  },
  {
    name: 'Parasitosis Externa (Piojos y Ácaros)',
    cause: 'Malófagos y ácaros (Columbicola, Dermanyssus)',
    symptoms: 'Picor, plumaje estropeado, anemia en casos graves',
    treatment: 'Ivermectina, sprays/pipetas de uso aviar',
    prevention: 'Baño de arena/agua con productos aviares, revisar axilas y bajo las alas, nidos limpios',
    season: 'Primavera-verano (calor); nidos en plena cría',
  },
  {
    name: 'Malaria Aviar',
    cause: 'Haemoproteus columbae',
    symptoms: 'Generalmente asintomática; bajón de forma en carreras duras',
    treatment: 'Sin tratamiento práctico consolidado en campo',
    prevention: 'Control de mosquitos y moscas de la paloma (vectores) en el palomar',
    season: 'Época de vectores (primavera-verano)',
  },
];

// ============================================
// FICHAS DE MEDICAMENTO CON DÍAS DE RETIRADA (P2-2)
// ============================================
export interface MedicationFicha {
  name: string;
  category: string;
  /** Vía de administración orientativa. */
  route: string;
  /** Días de retirada por defecto tras la última administración. */
  withdrawalDays: number;
}

export const MEDICATIONS_LIBRARY: MedicationFicha[] = [
  { name: 'Metronidazol (Flagyl)', category: 'Antiprotozoario', route: 'Agua de bebida (bebedero)', withdrawalDays: 5 },
  { name: 'Toltrazuril', category: 'Antiprotozoario (coccidios)', route: 'Agua de bebida (bebedero)', withdrawalDays: 10 },
  { name: 'Enrofloxacino (Baytril)', category: 'Antibiótico (fluoroquinolona)', route: 'Agua de bebida o vía oral individual', withdrawalDays: 10 },
  { name: 'Doxiciclina', category: 'Antibiótico (tetraciclina)', route: 'Agua de bebida (bebedero)', withdrawalDays: 10 },
  { name: 'Tilmicosina', category: 'Antibiótico (macrólido)', route: 'Agua de bebida (bebedero)', withdrawalDays: 10 },
  { name: 'Sulfonamidas', category: 'Antibiótico (sulfamidas)', route: 'Agua de bebida (bebedero)', withdrawalDays: 10 },
  { name: 'Ivermectina', category: 'Antiparasitario (interno y externo)', route: 'Vía oral individual o tópica', withdrawalDays: 7 },
  { name: 'Albendazol', category: 'Antihelmíntico', route: 'Vía oral individual', withdrawalDays: 7 },
  { name: 'Levamisol', category: 'Antihelmíntico', route: 'Agua de bebida (bebedero)', withdrawalDays: 7 },
  { name: 'Nistatina', category: 'Antifúngico', route: 'Vía oral individual', withdrawalDays: 5 },
  { name: 'Electrolitos', category: 'Soporte hidratante', route: 'Agua de bebida (bebedero)', withdrawalDays: 0 },
  { name: 'Probióticos', category: 'Soporte digestivo', route: 'Agua de bebida o alimento', withdrawalDays: 0 },
  { name: 'Vitaminas ADE', category: 'Suplemento nutricional', route: 'Alimento o agua de bebida', withdrawalDays: 0 },
  { name: 'Vacuna Paramixovirosis', category: 'Vacuna', route: 'Inyección subcutánea', withdrawalDays: 7 },
];

// ============================================
// MATCH DE MEDICAMENTO → FICHA (tolerante a variantes de escritura)
// ============================================
// El usuario escribe el medicamento como quiera («Enrofloxacino»,
// «enrofloxacino (baytril)», «Baytril»). Normalizamos: minúsculas, sin
// espacios laterales y comparando TAMBIÉN el nombre corto (la parte
// antes del paréntesis) para que «Baytril» encuentre la ficha de
// «Enrofloxacino (Baytril)». Sin resultado → null (medicamento libre:
// retirada 0 salvo que el usuario la indique).
// ============================================

/** Nombre corto de la ficha: parte antes del paréntesis, en minúsculas. */
function shortName(name: string): string {
  return name.split('(')[0].trim().toLowerCase();
}

/** Busca la ficha del vademécum por nombre (tolerante). */
export function findMedicationFicha(medication: string): MedicationFicha | null {
  if (!medication?.trim()) return null;
  const query = medication.trim().toLowerCase();
  const exact = MEDICATIONS_LIBRARY.find(
    (m) => m.name.toLowerCase() === query || shortName(m.name) === query,
  );
  if (exact) return exact;
  // Alias suelto: «Baytril» (paréntesis de otra ficha) también resuelve
  const alias = MEDICATIONS_LIBRARY.find((m) =>
    m.name
      .toLowerCase()
      .split(/[()]/)
      .some((part) => part.trim() === query),
  );
  return alias ?? null;
}

/** Días de retirada por defecto de un medicamento (0 si no está en catálogo). */
export function withdrawalDaysFor(medication: string): number {
  return findMedicationFicha(medication)?.withdrawalDays ?? 0;
}

/** Ficha de enfermedad por nombre exacto (para la UI de prevención). */
export function findDiseaseFicha(disease: string): DiseaseFicha | null {
  if (!disease?.trim()) return null;
  const query = disease.trim().toLowerCase();
  return (
    DISEASES_LIBRARY.find((d) => d.name.toLowerCase() === query) ??
    DISEASES_LIBRARY.find((d) => shortName(d.name) === query) ??
    null
  );
}
