// ============================================
// API: /api/pigeons/eligible - Palomas Elegibles para Reproducción
// ============================================
// GET - Retorna palomas que son elegibles para reproducirse.
//
// Parámetros de query requeridos:
//   - sex: 'MALE' o 'FEMALE' (sexo que se busca)
//
// Criterios de elegibilidad:
//   1. La paloma debe estar ACTIVA
//   2. No debe estar en ninguna reproducción activa
//      (estado diferente a COMPLETED y FAILED)
//   3. Debe ser del sexo solicitado
//
// Esto asegura que no se crucen palomas que ya están
// ocupadas en otra reproducción en curso.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const sex = searchParams.get('sex');

    // Validar que se proporcione el parámetro de sexo
    if (!sex || !['MALE', 'FEMALE'].includes(sex)) {
      return NextResponse.json(
        { error: 'El parámetro "sex" es requerido y debe ser MALE o FEMALE.' },
        { status: 400 }
      );
    }

    // Estados de reproducción que significan que la reproducción sigue activa
    const activeBreedingStates = [
      'CROSS_REGISTERED',
      'EGGS_LAID',
      'INCUBATING',
      'CHICKS_BORN',
    ];

    // Buscar IDs de palomas que están en reproducciones activas como macho
    // maleId y femaleId son campos requeridos, no necesitan filtro not:null
    const activeMaleIds = await db.breeding
      .findMany({
        where: {
          state: { in: activeBreedingStates },
        },
        select: { maleId: true },
      })
      .then((breedings) => breedings.map((b) => b.maleId));

    // Buscar IDs de palomas que están en reproducciones activas como hembra
    const activeFemaleIds = await db.breeding
      .findMany({
        where: {
          state: { in: activeBreedingStates },
        },
        select: { femaleId: true },
      })
      .then((breedings) => breedings.map((b) => b.femaleId));

    // Buscar IDs de palomas que están como corredores en reproducciones activas
    const activeFosterMaleIds = await db.breeding
      .findMany({
        where: {
          state: { in: activeBreedingStates },
          fosterMaleId: { not: null },
        },
        select: { fosterMaleId: true },
      })
      .then((breedings) => breedings.map((b) => b.fosterMaleId));

    const activeFosterFemaleIds = await db.breeding
      .findMany({
        where: {
          state: { in: activeBreedingStates },
          fosterFemaleId: { not: null },
        },
        select: { fosterFemaleId: true },
      })
      .then((breedings) => breedings.map((b) => b.fosterFemaleId));

    // Combinar todos los IDs de palomas no disponibles
    const unavailableIds = new Set([
      ...activeMaleIds,
      ...activeFemaleIds,
      ...activeFosterMaleIds,
      ...activeFosterFemaleIds,
    ]);

    // Buscar palomas activas del sexo solicitado que no estén ocupadas
    const eligiblePigeons = await db.pigeon.findMany({
      where: {
        status: 'ACTIVE',
        sex: sex,
        // Excluir palomas que ya están en reproducción activa
        id: { notIn: Array.from(unavailableIds) },
      },
      select: {
        id: true,
        name: true,
        color: true,
        sex: true,
        role: true,
        birthDate: true,
      },
      orderBy: { name: 'asc' },
    });

    return NextResponse.json(eligiblePigeons.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      sex: p.sex,
      role: p.role,
      birthDate: p.birthDate?.toISOString() ?? null,
    })));
  } catch (error) {
    console.error('Error al obtener palomas elegibles:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al obtener palomas elegibles' },
      { status: 500 }
    );
  }
}
