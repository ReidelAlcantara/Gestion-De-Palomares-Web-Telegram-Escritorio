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
import { cloudinaryPublicIdFromUrl } from '@/lib/image-url';
import cloudinary from '@/lib/cloudinary';
import { extractUserId } from '@/lib/auth';
import { readJsonWithByteLimit, BodyTooLargeError } from '@/lib/body-limit';
import { checkUploadRateLimit } from '@/lib/rate-limit';

// Tamaño máximo aceptado del payload base64 (~4MB de imagen)
const MAX_BASE64_LENGTH = 4 * 1024 * 1024 * 1.4;

// v4.9.0 (PG-23, auditoría 2026-11-28): techo de bytes del cuerpo ANTES
// de parsear. El body base64 infla ~1.4× el binario — el techo cubre el
// JSON con el data URL completo + margen. Se comprueba Content-Length
// (presente en las subidas reales del cliente) ANTES de request.json():
// así el servidor no lee, parsea ni mantiene en memoria payloads
// sobredimensionados. Un Content-Length ausente (chunked) sigue al
// control post-parseo de MAX_BASE64_LENGTH.
const MAX_BODY_BYTES = Math.ceil(MAX_BASE64_LENGTH) + 4096;

// v4.3.3 (P1-12 del informe): límite de dimensiones tras subir — una
// "bomba de descompresión" de pocos MB puede declarar 30.000×30.000 px.
const MAX_PIXELS = 40_000_000; // 40 MP

/**
 * v4.3.3 (P1-12): lee los magic bytes del base64 y devuelve el MIME
 * REAL del contenido (null si no coincide con ningún formato aceptado).
 * El header del data URL lo controla el cliente; el contenido, no.
 */
function sniffImageMime(base64Head: string): string | null {
  try {
    // 24 chars base64 = 18 bytes (múltiplo de 4: sin padding intermedio)
    const bin = atob(base64Head.slice(0, 24));
    const b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    const ascii = (s: string, off = 0) => {
      for (let i = 0; i < s.length; i++) if (b[off + i] !== s.charCodeAt(i)) return false;
      return true;
    };
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (b[0] === 0x89 && ascii('PNG\r\n\x1a\n')) return 'image/png';
    if (ascii('GIF8')) return 'image/gif';
    if (ascii('RIFF') && ascii('WEBP', 8)) return 'image/webp';
    if (ascii('ftyp', 4)) {
      const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
      if (['heic', 'heix', 'hevc', 'mif1', 'msf1'].includes(brand)) return 'image/heic';
      if (['avif', 'avis'].includes(brand)) return 'image/avif';
    }
    return null;
  } catch {
    return null;
  }
}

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

    // v4.9.0 (PG-23): rechazo temprano por Content-Length — antes de
    // leer/parsear el cuerpo. Ahorra memoria, CPU y el round-trip
    // completo de un payload que ya sabemos que excede el límite.
    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
        return NextResponse.json(
          { error: `La imagen es demasiado grande (máximo ~4MB). El cuerpo enviado supera el límite.` },
          { status: 413 }
        );
      }
    }

    // v4.25.0 (PG-23, auditoría 4.24.0 §6.3): tope REAL por stream — sin
    // Content-Length (chunked) el body entero se leía y parseaba antes
    // del control. El lector con tope cubre ambos casos (ver
    // src/lib/body-limit.ts); el rechazo de arriba sigue siendo el más
    // barato cuando el header existe.
    let body: { image?: string };
    try {
      body = await readJsonWithByteLimit<{ image?: string }>(request, MAX_BODY_BYTES);
    } catch (err) {
      if (err instanceof BodyTooLargeError) {
        return NextResponse.json(
          { error: `La imagen es demasiado grande (máximo ~4MB).` },
          { status: 413 }
        );
      }
      throw err; // JSON inválido → el catch general responde 500 como antes
    }
    const image: string | undefined = body?.image;

    // Validar que sea un data URL de imagen
    if (typeof image !== 'string') {
      return NextResponse.json(
        { error: 'Imagen inválida: se requiere un data URL de imagen (data:image/...)' },
        { status: 400 }
      );
    }
    const mimeMatch = image.match(/^data:(image\/(?:jpeg|png|webp|gif|heic|avif));base64,/i);
    if (!mimeMatch) {
      return NextResponse.json(
        { error: 'Imagen inválida: se requiere un data URL de imagen (data:image/...)' },
        { status: 400 }
      );
    }

    // v4.3.3 (P1-12): el MIME declarado en el data URL lo controla el
    // cliente — verificar el contenido REAL (magic bytes). Un SVG o un
    // HTML polyglot renombrado a "image/jpeg" no pasa; tampoco un
    // ejecutable o un archivo arbitrario.
    const declaredMime = mimeMatch[1].toLowerCase();
    const base64Head = image.slice(mimeMatch[0].length);
    const sniffedMime = sniffImageMime(base64Head);
    if (!sniffedMime || sniffedMime !== declaredMime) {
      return NextResponse.json(
        { error: 'El contenido del archivo no coincide con el formato declarado.' },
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

    // v4.3.3 (P1-12): bombas de descompresión — un archivo de pocos MB
    // puede declarar decenas de MP. Cloudinary informa las dimensiones
    // reales: si superan el tope, se destruye el asset y se rechaza.
    if ((result.width || 0) * (result.height || 0) > MAX_PIXELS) {
      await cloudinary.uploader.destroy(result.public_id).catch(() => {
        /* best-effort: el asset queda huérfano pero no se sirve */
      });
      return NextResponse.json(
        { error: 'La imagen supera las dimensiones permitidas (máximo 40 MP).' },
        { status: 400 }
      );
    }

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


    const { searchParams } = new URL(request.url);
    // v4.3.3 (P2-23 del informe): publicId directo (el POST ya lo
    // devuelve) — preferido sobre parsear la URL, porque las URLs
    // transformadas de Cloudinary (f_auto, w_…, encadenadas) pueden
    // no casar con la regex y el DELETE fallaba con 400.
    const publicIdParam = searchParams.get('publicId');
    let publicId: string | null = null;

    if (publicIdParam) {
      publicId = publicIdParam;
    } else {
      const url = searchParams.get('url');
      if (!url) {
        return NextResponse.json(
          { error: 'Parámetro requerido: publicId (o url como compatibilidad)' },
          { status: 400 }
        );
      }
      // Extraer el public_id de la URL de Cloudinary (compatibilidad):
      // v4.22.2 (B4, hallazgo CodeQL js/polynomial-redos): la extracción
      // es ahora una función PURA de operaciones lineales en
      // src/lib/image-url.ts (cloudinaryPublicIdFromUrl) — la regex
      // anterior `(.+)\.[a-zA-Z]+$` retrocedía polinómicamente sobre
      // URLs largas atacantes. Mismo contrato: null → 400.
      const extracted = cloudinaryPublicIdFromUrl(url);
      if (!extracted) {
        return NextResponse.json(
          { error: 'URL de imagen no válida (debe ser de Cloudinary)' },
          { status: 400 }
        );
      }
      publicId = extracted;
    }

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
