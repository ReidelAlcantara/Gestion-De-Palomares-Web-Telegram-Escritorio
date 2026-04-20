// ============================================
// API: SUBIDA DE IMÁGENES A VERCEL BLOB - PalomaGest
// POST /api/upload
// 
// Recibe una imagen base64, la valida y la sube a Vercel Blob.
// Retorna la URL pública de la imagen.
// 
// Body: { image: string (base64), filename?: string }
// Response: { url: string }
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { put } from '@vercel/blob';
import { extractUserId } from '@/lib/auth';

// ============================================
// POST - Subir imagen a Vercel Blob
// ============================================
export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado para subir imágenes' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { image, filename } = body;

    if (!image) {
      return NextResponse.json(
        { error: 'No se proporcionó imagen' },
        { status: 400 }
      );
    }

    // Validar formato base64
    if (!image.startsWith('data:image/')) {
      return NextResponse.json(
        { error: 'Formato de imagen inválido. Debe ser base64 data URL' },
        { status: 400 }
      );
    }

    // Extraer tipo MIME y datos base64
    const matches = image.match(/^data:(image\/\w+);base64,(.+)$/);
    if (!matches) {
      return NextResponse.json(
        { error: 'Formato base64 inválido' },
        { status: 400 }
      );
    }

    const mimeType = matches[1];
    const base64Data = matches[2];
    
    // Validar tipos de imagen permitidos
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(mimeType)) {
      return NextResponse.json(
        { error: 'Tipo de imagen no permitido. Use: JPEG, PNG, WebP o GIF' },
        { status: 400 }
      );
    }

    // Convertir base64 a Buffer
    const buffer = Buffer.from(base64Data, 'base64');
    
    // Validar tamaño máximo (5MB)
    const maxSize = 5 * 1024 * 1024; // 5MB
    if (buffer.length > maxSize) {
      return NextResponse.json(
        { error: 'Imagen demasiado grande. Máximo 5MB' },
        { status: 400 }
      );
    }

    // Generar nombre de archivo único
    const timestamp = Date.now();
    const randomString = Math.random().toString(36).substring(2, 8);
    const extension = mimeType.split('/')[1];
    const finalFilename = filename 
      ? `${filename}-${timestamp}-${randomString}.${extension}`
      : `upload-${timestamp}-${randomString}.${extension}`;

    // Subir a Vercel Blob
    const blob = await put(finalFilename, buffer, {
      contentType: mimeType,
      access: 'public',
    });

    return NextResponse.json({
      success: true,
      url: blob.url,
      pathname: blob.pathname,
    });

  } catch (error) {
    console.error('Error subiendo imagen:', error);
    return NextResponse.json(
      { error: 'Error interno al subir imagen' },
      { status: 500 }
    );
  }
}

// ============================================
// DELETE - Eliminar imagen de Vercel Blob
// ============================================
export async function DELETE(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 401 }
      );
    }
    
    const { searchParams } = new URL(request.url);
    const url = searchParams.get('url');

    if (!url) {
      return NextResponse.json(
        { error: 'URL de imagen requerida' },
        { status: 400 }
      );
    }

    // Nota: Para eliminar blobs, necesitamos el pathname
    // La URL tiene formato: https://xxxx.public.blob.vercel-storage.com/pathname
    const urlObj = new URL(url);
    const pathname = urlObj.pathname.substring(1); // Quitar el / inicial

    // Eliminar de Vercel Blob
    const { del } = await import('@vercel/blob');
    await del(pathname);

    return NextResponse.json({
      success: true,
      message: 'Imagen eliminada correctamente',
    });

  } catch (error) {
    console.error('Error eliminando imagen:', error);
    return NextResponse.json(
      { error: 'Error interno al eliminar imagen' },
      { status: 500 }
    );
  }
}
