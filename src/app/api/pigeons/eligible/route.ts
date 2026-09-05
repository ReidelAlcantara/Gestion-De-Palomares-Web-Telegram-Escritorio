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
import { extractUserId } from '@/lib/auth';
import { Sex, BreedingState } from '@/generated/prisma/client';

export async function GET(request: NextRequest) {
  try {
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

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
    const activeBreedingStates: BreedingState[] = [
      'CROSS_REGISTERED',
      'EGGS_LAID',
      'INCUBATING',
      'CHICKS_BORN',
    ];

    // Buscar IDs de palomas que están en reproducciones activas (del usuario)
    const activeBreedings = await db.breeding.findMany({
      where: {
        deletedAt: null,
        userId, // filtro estricto por usuario (Fase 0)
        state: { in: activeBreedingStates },
      },
      select: { 
        maleId: true, 
        femaleId: true, 
        fosterMaleId: true, 
        fosterFemaleId: true 
      },
    });

    // Combinar todos los IDs de palomas no disponibles
    const unavailableIds = new Set<string>();
    for (const b of activeBreedings) {
      if (b.maleId) unavailableIds.add(b.maleId);
      if (b.femaleId) unavailableIds.add(b.femaleId);
      if (b.fosterMaleId) unavailableIds.add(b.fosterMaleId);
      if (b.fosterFemaleId) unavailableIds.add(b.fosterFemaleId);
    }

    // Buscar palomas activas del sexo solicitado que no estén ocupadas
    const eligiblePigeons = await db.pigeon.findMany({
      where: {
        deletedAt: null,
        userId, // filtro estricto por usuario (Fase 0)
        status: 'ACTIVE',
        sex: sex as Sex,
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
