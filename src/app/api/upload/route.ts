// ============================================
// API: SUBIDA DE IMÁGENES A CLOUDINARY - PalomaGest
// POST /api/upload
// 
// Recibe una imagen base64, la valida y la sube a Cloudinary.
// Retorna la URL segura de la imagen optimizada.
// 
// Body: { image: string (base64), filename?: string, folder?: string }
// Response: { url: string, public_id: string }
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import cloudinary from '@/lib/cloudinary';
import { extractUserId } from '@/lib/auth';

// ============================================
// POST - Subir imagen a Cloudinary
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
    const { image, filename, folder = 'palomagest' } = body;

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

    // Subir a Cloudinary
    // Cloudinary acepta directamente el Data URL (base64 con prefix)
    const uploadResponse = await cloudinary.uploader.upload(image, {
      folder: folder,
      public_id: filename ? `${filename}-${Date.now()}` : undefined,
      resource_type: 'image',
      // Optimizaciones automáticas:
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
// DELETE - Eliminar imagen de Cloudinary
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

    // Extraer public_id de la URL de Cloudinary
    // Formato típico: https://res.cloudinary.com/cloud_name/image/upload/v1234567/folder/public_id.jpg
    // Necesitamos: folder/public_id
    try {
      const parts = url.split('/');
      const lastPart = parts[parts.length - 1]; // public_id.jpg
      const publicIdWithFolder = parts.slice(parts.indexOf('upload') + 2).join('/'); // folder/public_id.jpg
      const publicId = publicIdWithFolder.split('.')[0]; // folder/public_id

      if (!publicId) throw new Error('No se pudo extraer el public_id');

      // Eliminar de Cloudinary
      const result = await cloudinary.uploader.destroy(publicId);

      if (result.result !== 'ok') {
        console.warn('Advertencia al eliminar en Cloudinary:', result);
      }

      return NextResponse.json({
        success: true,
        message: 'Imagen eliminada correctamente',
        result: result.result
      });
    } catch (parseError) {
      console.error('Error parseando URL de Cloudinary:', parseError);
      return NextResponse.json(
        { error: 'URL de Cloudinary no válida o malformada' },
        { status: 400 }
      );
    }

  } catch (error: any) {
    console.error('Error eliminando imagen en Cloudinary:', error);
    return NextResponse.json(
      { error: error.message || 'Error interno al eliminar imagen' },
      { status: 500 }
    );
  }
}

