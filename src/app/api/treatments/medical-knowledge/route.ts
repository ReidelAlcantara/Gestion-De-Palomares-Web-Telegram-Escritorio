// ============================================
// API: /api/treatments/medical-knowledge - Base de Conocimiento Médica
// ============================================
// GET - Retorna la BIBLIOTECA MÉDICA AMPLIADA (V5 Fase C, P2-5) y el
//        catálogo de medicamentos con días de retirada (P2-2):
//   - diseases: fichas { name, symptoms, treatment, cause, prevention, season }
//   - medications: strings con nombres (contrato v4 intacto)
//   - medicationFichas: fichas completas { name, category, route, withdrawalDays }
//   - catalogVersion: VADEMECUM_VERSION (semilla versionada del plan V5)
//   - categories, frequencies: listas del formulario (contrato v4)
//   - disclaimer: aviso veterinario por CONTRATO (fuente única en
//     src/lib/medical-disclaimer.ts — plan fase 4 §B2, ítem 4)
//
// V5 Fase C: el contenido vive en src/lib/vademecum.ts (semilla
// versionada, una sola fuente de verdad con la UI que prellena la
// retirada); esta ruta es el contrato que lo sirve. Los campos NUEVOS
// (prevention/season/medicationFichas/catalogVersion) son aditivos:
// un consumidor v4 sigue leyendo los viejos sin tocar nada.
// ============================================
import { NextResponse } from 'next/server';
import { MEDICAL_DISCLAIMER } from '@/lib/medical-disclaimer';
import {
  DISEASES_LIBRARY,
  MEDICATIONS_LIBRARY,
  VADEMECUM_VERSION,
} from '@/lib/vademecum';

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
      // P2-5: las 9 fichas v4 ampliadas a la biblioteca completa, cada
      // una con prevención y guía por temporada (campos nuevos aditivos).
      diseases: DISEASES_LIBRARY,
      // Contrato v4 intacto: nombres de medicamentos como strings.
      medications: MEDICATIONS_LIBRARY.map((m) => m.name),
      // P2-2: fichas de medicamento con retirada, vía y categoría —
      // alimenta el prefill del formulario y la ficha del botiquín.
      medicationFichas: MEDICATIONS_LIBRARY,
      // Semilla versionada del plan V5: el cliente sabe qué revisión
      // del catálogo ya vio (futuras siembras de listas).
      catalogVersion: VADEMECUM_VERSION,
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
      // V5 Fase C: la retirada es orientativa y ajustable — el contrato
      // lo dice explícitamente para que cualquier consumidor del
      // catálogo lo transmita (honestidad de la monetización/función).
      withdrawalDisclaimer:
        'Los días de retirada del catálogo son valores orientativos del sector; ajústalos a la normativa de tu federación al registrar el tratamiento.',
    });
  } catch (error) {
    console.error('Error al obtener base de conocimiento médica:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
