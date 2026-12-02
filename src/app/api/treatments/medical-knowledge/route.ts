// ============================================
// API: /api/treatments/medical-knowledge - Base de Conocimiento Médica
// ============================================
// GET - Retorna enfermedades y medicamentos pre-cargados
//        para ser usados en los formularios de tratamiento.
//
// No requiere parámetros.
//
// Retorna:
//   - diseases: array de objetos { name, symptoms, treatment, cause }
//   - medications: array de strings con nombres de medicamentos
//   - categories: array de objetos { name, description }
//   - frequencies: array de strings con opciones de frecuencia
//   - disclaimer: aviso veterinario por CONTRATO (fuente única en
//     src/lib/medical-disclaimer.ts — plan fase 4 §B2, ítem 4: el aviso
//     NO depende de que el consumidor recuerde pintarlo)
// ============================================
import { NextResponse } from 'next/server';
import { MEDICAL_DISCLAIMER } from '@/lib/medical-disclaimer';

// ============================================
// Base de datos médica pre-cargada (no editable por usuario)
// Basada en las enfermedades comunes de palomas mensajeras
// ============================================
const DISEASES = [
  {
    name: 'Tricomoniasis (Moquillo)',
    cause: 'Trichomonas gallinae',
    symptoms: 'Placas amarillentas en garganta, dificultad para tragar, pérdida de peso',
    treatment: 'Metronidazol (Flagyl)',
  },
  {
    name: 'Coccidiosis',
    cause: 'Eimeria spp.',
    symptoms: 'Diarrea, pérdida de peso, letargo',
    treatment: 'Sulfonamidas, Toltrazuril',
  },
  {
    name: 'Infecciones Respiratorias (Ornitosis/Micoplasmosis)',
    cause: 'Bacterias',
    symptoms: 'Estornudos, secreción nasal, dificultad respiratoria',
    treatment: 'Enrofloxacino, Doxiciclina, Tilmicosina',
  },
  {
    name: 'Parasitosis Interna (Lombrices)',
    cause: 'Ascaridia, Capillaria',
    symptoms: 'Pérdida de peso, diarrea',
    treatment: 'Ivermectina, Albendazol, Levamisol',
  },
  {
    name: 'Salmonelosis (Paratifosis)',
    cause: 'Salmonella',
    symptoms: 'Diarrea, hinchazón articular, signos nerviosos',
    treatment: 'Enrofloxacino, Baytril',
  },
  {
    name: 'Adenovirosis (Enfermedad del Pichón)',
    cause: 'Adenovirus',
    symptoms: 'Vómitos, diarrea en pichones',
    treatment: 'Cuidados de soporte, electrolitos, probióticos',
  },
  {
    name: 'Paramixovirosis (Newcastle)',
    cause: 'Paramixovirus',
    symptoms: 'Cuello torcido, signos nerviosos, diarrea',
    treatment: 'Prevención: Vacunación',
  },
  {
    name: 'Viruela Aviar',
    cause: 'Avipoxvirus',
    symptoms: 'Lesiones cutáneas, costras alrededor del pico y ojos',
    treatment: 'Cuidados de soporte',
  },
  {
    name: 'Infecciones Fúngicas (Candidiasis)',
    cause: 'Candida spp.',
    symptoms: 'Placas blancas en boca, dificultad para alimentarse',
    treatment: 'Nistatina',
  },
];

const MEDICATIONS = [
  'Metronidazol (Flagyl)',
  'Toltrazuril',
  'Enrofloxacino (Baytril)',
  'Doxiciclina',
  'Tilmicosina',
  'Ivermectina',
  'Albendazol',
  'Levamisol',
  'Sulfonamidas',
  'Nistatina',
  'Electrolitos',
  'Probióticos',
  'Vitaminas ADE',
  'Vacuna Paramixovirosis',
];

const CATEGORIES = [
  { name: 'Antibióticos', description: 'Tratamientos con agentes antibacterianos' },
  { name: 'Antiparasitarios', description: 'Tratamientos contra parásitos internos y externos' },
  { name: 'Antiinflamatorios', description: 'Medicamentos para reducir inflamación y dolor' },
  { name: 'Vitaminas y Suplementos', description: 'Suplementos nutricionales' },
  { name: 'Vacunas', description: 'Profilaxis inmunológica' },
  { name: 'Profilaxis', description: 'Tratamientos preventivos' },
];

const FREQUENCIES = [
  'Diario',
  'Cada 12 horas',
  'Cada 8 horas',
  'Semanal',
  'Cada 3 días',
  'Dosis única',
];

export async function GET() {
  try {
    return NextResponse.json({
      diseases: DISEASES,
      medications: MEDICATIONS,
      categories: CATEGORIES,
      frequencies: FREQUENCIES,
      // v4.9.0 (PG-26): aviso de alcance veterinario — el catálogo es
      // orientativo y NO constituye diagnóstico ni prescripción.
      // v4.22.0 (plan fase 4 §B2, ítem 4): FUENTE ÚNICA — la constante
      // vive en src/lib/medical-disclaimer.ts y el formulario usa la
      // MISMA como respaldo local (antes eran dos redacciones que
      // divergían; un consumidor futuro del contrato siempre ve el
      // aviso, sin depender de la UI).
      disclaimer: MEDICAL_DISCLAIMER,
    });
  } catch (error) {
    console.error('Error al obtener base de conocimiento médica:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
