// ============================================
// CLIENTE VERCEL BLOB - PalomaGest
// Utilidades para subir y eliminar imágenes
// ============================================

/**
 * Comprime una imagen antes de subirla
 * @param file - Archivo de imagen
 * @param maxWidth - Ancho máximo (default: 800)
 * @param quality - Calidad de compresión (default: 0.7)
 * @returns Promise<Blob> - Imagen comprimida
 */
export async function compressImage(
  file: File,
  maxWidth: number = 800,
  quality: number = 0.7
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();

    reader.onload = (e) => {
      img.src = e.target?.result as string;
    };

    reader.onerror = () => reject(new Error('Error leyendo archivo'));

    img.onload = () => {
      const canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;

      // Redimensionar si es más ancho que maxWidth
      if (width > maxWidth) {
        height = (height * maxWidth) / width;
        width = maxWidth;
      }

      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Error creando canvas context'));
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Error comprimiendo imagen'));
        },
        'image/webp',
        quality
      );
    };

    img.onerror = () => reject(new Error('Error cargando imagen'));
    reader.readAsDataURL(file);
  });
}

/**
 * Convierte un File a base64 data URL
 * @param file - Archivo
 * @returns Promise<string> - Data URL base64
 */
export async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/**
 * Sube una imagen al servidor
 * @param imageData - Data URL base64 de la imagen
 * @param filename - Nombre opcional del archivo
 * @returns Promise<string> - URL de la imagen subida
 */
export async function uploadImage(
  imageData: string,
  filename?: string
): Promise<string> {
  const response = await fetch('/api/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: imageData, filename }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error subiendo imagen');
  }

  const data = await response.json();
  return data.url;
}

/**
 * Elimina una imagen del servidor
 * @param url - URL de la imagen a eliminar
 */
export async function deleteImage(url: string): Promise<void> {
  const response = await fetch(`/api/upload?url=${encodeURIComponent(url)}`, {
    method: 'DELETE',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error eliminando imagen');
  }
}

/**
 * Procesa y sube una imagen completa: comprime + convierte + sube
 * @param file - Archivo de imagen
 * @param maxWidth - Ancho máximo
 * @param filename - Nombre del archivo
 * @returns Promise<string> - URL de la imagen subida
 */
export async function processAndUploadImage(
  file: File,
  maxWidth?: number,
  filename?: string
): Promise<string> {
  // Comprimir imagen
  const compressed = await compressImage(file, maxWidth);
  
  // Convertir a base64
  const base64 = await fileToBase64(
    new File([compressed], file.name, { type: 'image/webp' })
  );
  
  // Subir
  return uploadImage(base64, filename);
}
