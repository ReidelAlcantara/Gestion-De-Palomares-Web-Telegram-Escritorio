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
// Las enfermedades y medicamentos se guardan como items
// de las listas configurables DISEASES y MEDICATIONS
// respectivamente, vinculados al primer usuario.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { ConfigurableListType } from '@/generated/prisma/client';

// ============================================
// Datos de enfermedades comunes de palomas
// Basados en la sección 8 del AGENTS.md
// ============================================
const DISEASES = [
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

// ============================================
// Datos de medicamentos para tratamiento
// Basados en la sección 8 del AGENTS.md
// ============================================
const MEDICATIONS = [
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

// ============================================
// Colores predeterminados de palomas
// ============================================
const DEFAULT_COLORS = [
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

// ============================================
// Razas predeterminadas de palomas
// ============================================
const DEFAULT_BREEDS = [
  { value: 'Racer', sortOrder: 0 },
  { value: 'Colombo', sortOrder: 1 },
  { value: 'Mensajero', sortOrder: 2 },
  { value: 'Deportivo', sortOrder: 3 },
  { value: 'Buchón', sortOrder: 4 },
  { value: 'Jakobin', sortOrder: 5 },
  { value: 'Modena', sortOrder: 6 },
  { value: 'Lahore', sortOrder: 7 },
];

// ============================================
// Condiciones climáticas predeterminadas
// ============================================
const DEFAULT_WEATHER = [
  { value: 'Soleado', sortOrder: 0 },
  { value: 'Nublado', sortOrder: 1 },
  { value: 'Lluvioso', sortOrder: 2 },
  { value: 'Ventoso', sortOrder: 3 },
  { value: 'Nublado con lluvia', sortOrder: 4 },
  { value: 'Despejado', sortOrder: 5 },
  { value: 'Fresco', sortOrder: 6 },
  { value: 'Cálido', sortOrder: 7 },
];

// ============================================
// Categorías de artículos predeterminadas
// ============================================
const DEFAULT_CATEGORIES = [
  { value: 'Alimento', sortOrder: 0 },
  { value: 'Medicamento', sortOrder: 1 },
  { value: 'Accesorio', sortOrder: 2 },
  { value: 'Jaula', sortOrder: 3 },
  { value: 'Bebedero', sortOrder: 4 },
  { value: 'Comedero', sortOrder: 5 },
  { value: 'Otro', sortOrder: 6 },
];

// ============================================
// Frecuencias de administración de tratamientos
// ============================================
const DEFAULT_FREQUENCIES = [
  { value: 'Diario', sortOrder: 0 },
  { value: 'Cada 12 horas', sortOrder: 1 },
  { value: 'Cada 8 horas', sortOrder: 2 },
  { value: 'Cada 24 horas', sortOrder: 3 },
  { value: 'Semanal', sortOrder: 4 },
  { value: 'Quincenal', sortOrder: 5 },
];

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
