// ============================================
// API: /api/tokens — Tokens de la API v1 (P7-1, V5 Fase H)
// ============================================
// GET  - Lista los tokens del usuario (prefijo visible, uso, estado
//        de revocación). EL token completo JAMÁS vuelve: la BD guarda
//        su SHA-256 y la respuesta solo lleva el prefijo.
// POST - Crea un token (función Pro: requireProFeature 'api') y
//        devuelve el token completo UNA SOLA VEZ — el diálogo de la
//        UI lo muestra para copiarlo y no vuelve a estar disponible
//        (mismo modelo de secreto de un solo vistazo de la industria).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { requireProFeature } from '@/lib/freemium';
import { createApiToken, listApiTokens } from '@/lib/api-tokens';

/** Tope de tokens ACTIVOS por usuario (higiene de credenciales). */
const MAX_ACTIVE_TOKENS = 5;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }
    const tokens = await listApiTokens(userId);
    return NextResponse.json({ tokens });
  } catch (error) {
    console.error('Error al listar los tokens de API:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al listar los tokens' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }
    // V5 Fase H (P7-1): la API de integración es plan Pro (docs/API-V1.md).
    const proDeny = await requireProFeature(userId, 'api');
    if (proDeny) return proDeny;

    const body = await request.json();
    const { name } = body ?? {};
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 60) {
      return NextResponse.json(
        { error: 'Ponle un nombre de 1 a 60 caracteres al token (para reconocerlo)' },
        { status: 400 },
      );
    }

    // Higiene de credenciales: tope de tokens ACTIVOS por usuario —
    // revocar libera el cupo. Sin tope, un usuario acumula credenciales
    // dormidas que nadie auditúa (superficie de robo permanente).
    const tokens = await listApiTokens(userId);
    if (tokens.filter((t) => t.revokedAt === null).length >= MAX_ACTIVE_TOKENS) {
      return NextResponse.json(
        { error: `Ya tienes ${MAX_ACTIVE_TOKENS} tokens activos — revoca alguno antes de crear otro` },
        { status: 400 },
      );
    }

    const created = await createApiToken(userId, name.trim());
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Error al crear el token de API:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al crear el token' },
      { status: 500 },
    );
  }
}
