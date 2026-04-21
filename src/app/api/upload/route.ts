// ============================================
// API: SUBIDA DE IMÁGENES A CLOUDINARY - PalomaGest
// POST /api/upload
// 
// Recibe una imagen base64, la valida y la sube a Cloudinary.
// Retorna la URL segura de la imagen optimizada.
// 
// AISLAMIENTO: Las imágenes se guardan en carpetas por usuario:
// palomagest/users/{userId}/...
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import cloudinary from '@/lib/cloudinary';
import { extractUserId } from '@/lib/auth';

// ============================================
// POST - Subir imagen a Cloudinary (aislada por usuario)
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
    const { image, filename, folder = 'pigeons' } = body;

    if (!image) {
      return NextResponse.json(
        { error: 'No se proporcionó imagen' },
        { status: 400 }
      );
    }

    // Validar formato base64
    if (!image.startsWith('data:image/')) {
      return NextResponse.json(
        { error: 'Formato de imagen inválido' },
        { status: 400 }
      );
    }

    // Definir ruta aislada por usuario
    // Formato: palomagest/users/{userId}/{folder}
    const userFolder = `palomagest/users/${userId}/${folder}`;

    // Subir a Cloudinary
    const uploadResponse = await cloudinary.uploader.upload(image, {
      folder: userFolder,
      public_id: filename ? `${filename}-${Date.now()}` : undefined,
      resource_type: 'image',
      transformation: [
        { quality: 'auto', fetch_format: 'auto' }
      ]
    });

    return NextResponse.json({
      success: true,
      url: uploadResponse.secure_url,
      public_id: uploadResponse.public_id,
    });

  } catch (error: any) {
    console.error('Error subiendo imagen a Cloudinary:', error);
    return NextResponse.json(
      { error: error.message || 'Error interno al subir imagen' },
      { status: 500 }
    );
  }
}

// ============================================
// DELETE - Eliminar imagen de Cloudinary (con verificación de dueño)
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

    // Extraer public_id de la URL
    try {
      const parts = url.split('/');
      const publicIdWithFolder = parts.slice(parts.indexOf('upload') + 2).join('/');
      const publicId = publicIdWithFolder.split('.')[0]; 

      if (!publicId) throw new Error('No se pudo extraer el public_id');

      // VERIFICACIÓN DE SEGURIDAD:
      // El publicId DEBE contener la carpeta del usuario actual
      // Ruta esperada: palomagest/users/{userId}/...
      const expectedPrefix = `palomagest/users/${userId}`;
      if (!publicId.startsWith(expectedPrefix)) {
        console.warn(`Intento de eliminación no autorizado: Usuario ${userId} intentó borrar ${publicId}`);
        return NextResponse.json(
          { error: 'No tienes permiso para eliminar esta imagen' },
          { status: 403 }
        );
      }

      // Eliminar de Cloudinary
      const result = await cloudinary.uploader.destroy(publicId);

      return NextResponse.json({
        success: true,
        message: 'Imagen eliminada correctamente',
        result: result.result
      });
    } catch (parseError) {
      return NextResponse.json(
        { error: 'URL de imagen no válida' },
        { status: 400 }
      );
    }

  } catch (error: any) {
    console.error('Error eliminando imagen en Cloudinary:', error);
    return NextResponse.json(
      { error: 'Error interno al eliminar imagen' },
      { status: 500 }
    );
  }
}


