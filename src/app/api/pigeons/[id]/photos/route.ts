// ============================================
// API: /api/pigeons/[id]/photos — galería del ejemplar (v4.4.0)
// ============================================
// GET    — lista las fotos activas (deletedAt: null), más recientes
//          primero. Solo datos propios: WHERE pigeonId + userId.
// POST   — { url } añade una foto. La subida del archivo se hace
//          ANTES desde el cliente vía /api/upload (Cloudinary, base64);
//          aquí solo se persiste la URL resultante (paridad con
//          Pigeon.photo). Límite: 12 fotos por ejemplar.
// DELETE — ?photoId=<id> soft-delete de una foto (deletedAt = now).
//          El almacenamiento de Cloudinary se reutiliza; no destruimos
//          la URL porque PDFs compartidos podrían referenciarla.
//
// Todo exige: sesión + propiedad del ejemplar + licencia (escrituras).
// Nota de diseño: la galería NO entra al sync offline (las subidas
// exigen red de todos modos; el espejo no crece con URLs).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireActiveLicense } from '@/lib/license-guard';

const MAX_PHOTOS_PER_PIGEON = 12;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    // Propiedad del ejemplar (los ids no son secretos, los datos sí)
    const pigeon = await db.pigeon.findFirst({
      where: { id, userId, deletedAt: null },
      select: { id: true },
    });
    if (!pigeon) {
      return NextResponse.json({ error: 'Paloma no encontrada' }, { status: 404 });
    }

    const photos = await db.pigeonPhoto.findMany({
      where: { pigeonId: id, userId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, url: true, createdAt: true },
    });
    return NextResponse.json(photos);
  } catch (error) {
    console.error('Error listando galería:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const pigeon = await db.pigeon.findFirst({
      where: { id, userId, deletedAt: null },
      select: { id: true },
    });
    if (!pigeon) {
      return NextResponse.json({ error: 'Paloma no encontrada' }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const url = typeof body?.url === 'string' ? body.url.trim() : '';
    // Contrato mínimo de URL http(s): la subida real ya validó el archivo
    if (!url || !/^https?:\/\//i.test(url) || url.length > 2048) {
      return NextResponse.json({ error: 'URL de imagen inválida' }, { status: 400 });
    }

    const existing = await db.pigeonPhoto.count({
      where: { pigeonId: id, userId, deletedAt: null },
    });
    if (existing >= MAX_PHOTOS_PER_PIGEON) {
      return NextResponse.json(
        { error: `Máximo ${MAX_PHOTOS_PER_PIGEON} fotos por ejemplar` },
        { status: 422 }
      );
    }

    const photo = await db.pigeonPhoto.create({
      data: { userId, pigeonId: id, url },
      select: { id: true, url: true, createdAt: true },
    });
    return NextResponse.json(photo, { status: 201 });
  } catch (error) {
    console.error('Error añadiendo foto a la galería:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const photoId = new URL(request.url).searchParams.get('photoId');
    if (!photoId) {
      return NextResponse.json({ error: 'Falta ?photoId' }, { status: 400 });
    }

    // Propiedad doble: foto + ejemplar, ambos del usuario
    const photo = await db.pigeonPhoto.findFirst({
      where: { id: photoId, userId, pigeonId: id, deletedAt: null },
      select: { id: true },
    });
    if (!photo) {
      return NextResponse.json({ error: 'Foto no encontrada' }, { status: 404 });
    }

    await db.pigeonPhoto.update({
      where: { id: photoId },
      data: { deletedAt: new Date() },
    });
    return NextResponse.json({ message: 'Foto eliminada de la galería' });
  } catch (error) {
    console.error('Error eliminando foto:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
