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
// ============================================
import { NextResponse } from 'next/server';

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
      // v4.9.0 (PG-26, auditoría 2026-11-28): aviso de alcance
      // veterinario — el catálogo es orientativo (relación
      // enfermedades↔síntomas↔medicamentos de uso común en columbarios)
      // y NO constituye diagnóstico ni prescripción. La UI lo muestra
      // visible junto al catálogo.
      disclaimer:
        'Información orientativa para criadores: no sustituye el diagnóstico ni la prescripción de un veterinario. Ante signos clínicos, consulta a un especialista antes de medicar.',
    });
  } catch (error) {
    console.error('Error al obtener base de conocimiento médica:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
