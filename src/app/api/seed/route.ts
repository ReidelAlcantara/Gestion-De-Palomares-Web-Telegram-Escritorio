// ============================================
// API: /api/seed - Datos Iniciales (Seed)
// ============================================
// POST - Siembra datos iniciales en la base de datos.
//
// Este endpoint puede llamarse múltiples veces de forma
// segura (lógica upsert). Se usa para poblar:
//   1. Base de conocimiento médica (enfermedades y medicamentos)
//   2. Listas configurables predeterminadas
//   3. Frecuencias de administración de tratamientos
//
// v4.1.0 (Fase C1): las listas base viven en src/lib/seed-data.ts
// (fuente única compartida con el OnboardingWizard, que siembra lo
// mismo offline encolando ops de catálogo al motor de sync).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireActiveLicense } from '@/lib/license-guard';
import { ConfigurableListType } from '@/generated/prisma/client';
import {
  SEED_DISEASES,
  SEED_MEDICATIONS,
  SEED_COLORS,
  SEED_BREEDS,
  SEED_WEATHER,
  SEED_CATEGORIES,
  SEED_FREQUENCIES,
} from '@/lib/seed-data';

const DISEASES = SEED_DISEASES;
const MEDICATIONS = SEED_MEDICATIONS;
const DEFAULT_COLORS = SEED_COLORS;
const DEFAULT_BREEDS = SEED_BREEDS;
const DEFAULT_WEATHER = SEED_WEATHER;
const DEFAULT_CATEGORIES = SEED_CATEGORIES;
const DEFAULT_FREQUENCIES = SEED_FREQUENCIES;

export async function POST(request: NextRequest) {
  try {
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // Rechazar si no hay autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    // Función auxiliar para insertar items con upsert (seguro para llamadas múltiples)
    async function seedList(listType: ConfigurableListType, items: { value: string; sortOrder: number }[]) {
      for (const item of items) {
        await db.configurableList.upsert({
          where: {
            userId_listType_value: {
              userId: user!.id,
              listType,
              value: item.value,
            },
          },
          update: {}, // No sobreescribir si ya existe
          create: {
            userId: user!.id,
            listType,
            value: item.value,
            sortOrder: item.sortOrder,
          },
        });
      }
    }

    // Sembrar todas las listas configurables
    await seedList('DISEASES', DISEASES);
    await seedList('MEDICATIONS', MEDICATIONS);
    await seedList('PIGEON_COLORS', DEFAULT_COLORS);
    await seedList('PIGEON_BREEDS', DEFAULT_BREEDS);
    await seedList('WEATHER_CONDITIONS', DEFAULT_WEATHER);
    await seedList('ARTICLE_CATEGORIES', DEFAULT_CATEGORIES);
    await seedList('TREATMENT_FREQUENCIES', DEFAULT_FREQUENCIES);

    return NextResponse.json({
      message: 'Datos iniciales sembrados exitosamente',
      seeded: {
        diseases: DISEASES.length,
        medications: MEDICATIONS.length,
        colors: DEFAULT_COLORS.length,
        breeds: DEFAULT_BREEDS.length,
        weather: DEFAULT_WEATHER.length,
        categories: DEFAULT_CATEGORIES.length,
        frequencies: DEFAULT_FREQUENCIES.length,
      },
    });
  } catch (error) {
    console.error('Error al sembrar datos iniciales:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al sembrar los datos' },
      { status: 500 }
    );
  }
}
