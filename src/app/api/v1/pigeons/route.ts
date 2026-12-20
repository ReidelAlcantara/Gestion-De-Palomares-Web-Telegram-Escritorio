// ============================================
// API: /api/v1/pigeons — API v1 pública (P7-1, V5 Fase H)
// ============================================
// GET - Palomas del dueño del token (lectura para integraciones:
//       dashboards propios, scripts de análisis, relojes del club).
//       Autenticación: Bearer token de la API v1 (docs/API-V1.md) +
//       plan Pro + cuota de ritmo por token (authenticateV1).
//       Solo lectura: la v1 no expone mutaciones (los datos del
//       palomar siguen entrando por la app — una superficie de
//       escritura pública exige otro diseño de auditoría).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authenticateV1 } from '@/lib/api-v1';

/** Tope de filas por página (la misma regla del listado interno). */
const MAX_LIMIT = 200;
const DEFAULT_LIMIT = 50;

export async function GET(request: NextRequest) {
  const auth = await authenticateV1(request);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    // Tipado literal del enum de estado (sin esto Prisma rechaza string)
    const status: 'ACTIVE' | 'INACTIVE' =
      searchParams.get('status') === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const limitRaw = Number(searchParams.get('limit') ?? DEFAULT_LIMIT);
    const offsetRaw = Number(searchParams.get('offset') ?? 0);
    // Saneo explícito: limit 1–200, offset ≥ 0 — NaN o negativos caen
    // al default (un integrador no rompe su script por un typo).
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), MAX_LIMIT) : DEFAULT_LIMIT;
    const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.trunc(offsetRaw) : 0;

    const where = { userId: auth.userId, deletedAt: null, status };

    const [rows, total] = await Promise.all([
      db.pigeon.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: offset,
      }),
      db.pigeon.count({ where }),
    ]);

    // Proyección de solo lectura SIN PII del dueño (los nombres de
    // palomas son del nicho, no datos personales de terceros).
    const data = rows.map((p) => ({
      id: p.id,
      name: p.name,
      ringNumber: p.ringNumber,
      chipCode: p.chipCode,
      sex: p.sex,
      role: p.role,
      status: p.status,
      color: p.color,
      breed: p.breed,
      birthDate: p.birthDate?.toISOString() ?? null,
      lineageName: p.lineageName,
      eyeColor: p.eyeColor,
      featherPattern: p.featherPattern,
      coi: p.coi,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }));

    return NextResponse.json({ data, meta: { total, limit, offset, status } });
  } catch (error) {
    console.error('Error en /api/v1/pigeons:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al consultar las palomas' },
      { status: 500 },
    );
  }
}
