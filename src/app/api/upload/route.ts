// ============================================
// API: /api/upload - Subida de Imágenes (Cloudinary)
// ============================================
// POST   - Sube una imagen (data URL base64) a Cloudinary.
//          Body: { image: <dataURL base64>, filename?: string }
//          Response: { url: <URL pública de la imagen> }
//
// DELETE - Elimina una imagen de Cloudinary por su URL.
//          Query: ?url=<URL de la imagen>
//          Response: { success: true }
//
// FIX: esta ruta era llamada por AddPigeonForm, PigeonProfileScreen
// y CompraVentaScreen pero NO EXISTÍA (la subida de fotos estaba
// rota en producción). Ahora se implementa sobre Cloudinary,
// cuyas credenciales ya están configuradas en Vercel.
//
// Autenticación requerida (JWT o initData de Telegram).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import cloudinary from '@/lib/cloudinary';
import { extractUserId } from '@/lib/auth';
import { requireActiveLicense } from '@/lib/license-guard';
import { checkUploadRateLimit } from '@/lib/rate-limit';

// Tamaño máximo aceptado del payload base64 (~4MB de imagen)
const MAX_BASE64_LENGTH = 4 * 1024 * 1024 * 1.4;

export async function POST(request: NextRequest) {
  try {
    // Exigir autenticación
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado. Debes iniciar sesión.' },
        { status: 401 }
      );
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    // Rate limiting: 30 subidas por 10 minutos por usuario
    const rateLimit = checkUploadRateLimit(userId);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: `Demasiadas subidas. Intenta en ${rateLimit.retryAfter} segundos.` },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.retryAfter || 60) },
        }
      );
    }

    const body = await request.json();
    const { image } = body;

    // Validar que sea un data URL de imagen
    if (!image || typeof image !== 'string' || !/^data:image\/(jpeg|png|webp|gif|heic|avif);base64,/i.test(image)) {
      return NextResponse.json(
        { error: 'Imagen inválida: se requiere un data URL de imagen (data:image/...)' },
        { status: 400 }
      );
    }

    if (image.length > MAX_BASE64_LENGTH) {
      return NextResponse.json(
        { error: 'La imagen es demasiado grande (máximo ~4MB)' },
        { status: 413 }
      );
    }

    // Subir a Cloudinary (el SDK acepta data URLs directamente).
    // v4.2.0 (auditoría C1): carpeta POR USUARIO — permite verificar
    // propiedad en el DELETE (antes: carpeta común 'palomagest' y
    // cualquier usuario autenticado podía destruir imágenes ajenas).
    const result = await cloudinary.uploader.upload(image, {
      folder: `palomagest/${userId}`,
      resource_type: 'image',
    });

    return NextResponse.json({
      url: result.secure_url,
      publicId: result.public_id,
      width: result.width,
      height: result.height,
      format: result.format,
    });
  } catch (error) {
    console.error('[UPLOAD] Error subiendo imagen:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al subir la imagen' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    // Exigir autenticación
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado. Debes iniciar sesión.' },
        { status: 401 }
      );
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const { searchParams } = new URL(request.url);
    const url = searchParams.get('url');

    if (!url) {
      return NextResponse.json(
        { error: 'Parámetro url requerido' },
        { status: 400 }
      );
    }

    // Extraer el public_id de la URL de Cloudinary:
    // https://res.cloudinary.com/<cloud>/image/upload/v<version>/<public_id>.<ext>
    const match = url.match(/res\.cloudinary\.com\/[^/]+\/image\/upload\/(?:v\d+\/)?(.+)\.[a-zA-Z]+$/);
    if (!match) {
      return NextResponse.json(
        { error: 'URL de imagen no válida (debe ser de Cloudinary)' },
        { status: 400 }
      );
    }

    const publicId = match[1];

    // v4.2.0 (auditoría C1 — CRÍTICO): solo se pueden eliminar imágenes
    // PROPIAS (carpeta del usuario: palomagest/<userId>/…). Antes bastaba
    // el prefijo 'palomagest' común → cualquier usuario autenticado que
    // conociera una URL ajena (p. ej. fotos del mercado común) podía
    // destruirla. Las imágenes legacy (carpeta plana 'palomagest/...')
    // ya no son borrables por API: quedan huérfanas en Cloudinary (coste
    // menor frente a la pérdida de integridad).
    if (!publicId.startsWith(`palomagest/${userId}/`)) {
      return NextResponse.json(
        { error: 'Solo puedes eliminar tus propias imágenes' },
        { status: 403 }
      );
    }

    const result = await cloudinary.uploader.destroy(publicId);

    return NextResponse.json({
      success: true,
      result: result.result, // 'ok' | 'not found'
    });
  } catch (error) {
    console.error('[UPLOAD] Error eliminando imagen:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al eliminar la imagen' },
      { status: 500 }
    );
  }
}
