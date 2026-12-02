// ============================================
// GALERÍA DE FOTOS DEL EJEMPLAR - PalomaGest v4.4.0
// ============================================
// Grid de miniaturas + lightbox a pantalla completa. Añadir usa el
// MISMO flujo que la foto principal (input file → base64 →
// /api/upload a Cloudinary) y persiste la URL en /api/pigeons/[id]/photos.
// Borrar = soft delete (la URL de Cloudinary se conserva: PDFs ya
// compartidos pueden referenciarla).
//
// Diseño online-first (documentado): la subida exige red de todos
// modos; el listado cachea en memoria durante la sesión del perfil.
// ============================================
'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Camera, Loader2, Trash2, X, Images } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { prepareImageForUpload } from '@/lib/image-resize';
import { optimizedImageUrl } from '@/lib/image-url';

interface GalleryPhoto {
  id: string;
  url: string;
  createdAt: string;
}

interface PigeonGalleryProps {
  pigeonId: string;
  /** solo ejemplares activos pueden subir/borrar (paridad del resto del perfil) */
  isActive: boolean;
}

const MAX_PHOTOS = 12;

export function PigeonGallery({ pigeonId, isActive }: PigeonGalleryProps) {
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<GalleryPhoto | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/pigeons/${pigeonId}/photos`);
      if (res.ok) setPhotos(await res.json());
    } catch {
      // sin red: la galería queda vacía hasta la próxima visita
    } finally {
      setIsLoading(false);
    }
  }, [pigeonId]);

  // Carga al montar (la galería es secundaria al perfil: no bloquea).
  // Microtask: mismo patrón del resto de la app para difiere el
  // setState inicial fuera del cuerpo síncrono del effect.
  useEffect(() => {
    queueMicrotask(() => {
      void load();
    });
  }, [load]);

  const handleAdd = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // permitir re-seleccionar el mismo archivo
    if (!file) return;
    if (photos.length >= MAX_PHOTOS) {
      toast.error(`Máximo ${MAX_PHOTOS} fotos por ejemplar`);
      return;
    }
    setIsUploading(true);
    try {
      // Fase 3 (PG-23): procesar la imagen ANTES de subir (reduce fotos de
      // cámara en el cliente; ante cualquier fallo, original intacto)
      const prepared = await prepareImageForUpload(file);
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(prepared.blob);
      });
      // 1. Subir a Cloudinary (misma vía que la foto principal)
      const up = await apiFetch('/api/upload', {
        signal: AbortSignal.timeout(120_000),
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: dataUrl, filename: `pigeon-${pigeonId}-${Date.now()}` }),
      });
      if (!up.ok) throw new Error('upload');
      const { url } = await up.json();
      // 2. Persistir la URL en la galería
      const res = await apiFetch(`/api/pigeons/${pigeonId}/photos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      if (res.ok) {
        const photo: GalleryPhoto = await res.json();
        setPhotos((prev) => [photo, ...prev]);
        toast.success('Foto añadida a la galería');
      } else {
        const d = await res.json().catch(() => ({}));
        toast.error(d.error || 'No se pudo añadir la foto');
      }
    } catch {
      toast.error('Error al subir la foto');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDelete = async (photo: GalleryPhoto) => {
    setDeletingId(photo.id);
    try {
      const res = await apiFetch(`/api/pigeons/${pigeonId}/photos?photoId=${photo.id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
        if (lightbox?.id === photo.id) setLightbox(null);
        toast.success('Foto eliminada');
      } else {
        toast.error('No se pudo eliminar la foto');
      }
    } catch {
      toast.error('Error de red al eliminar');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="glass-card p-5 rounded-2xl space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-2">
          <Images className="size-3" /> Galería ({photos.length}/{MAX_PHOTOS})
        </p>
        {isActive && (
          <button
            onClick={() => inputRef.current?.click()}
            disabled={isUploading || photos.length >= MAX_PHOTOS}
            aria-label="Añadir foto a la galería"
            className="size-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center disabled:opacity-40"
          >
            {isUploading ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
          </button>
        )}
      </div>
      <input
        type="file"
        ref={inputRef}
        className="hidden"
        accept="image/*"
        onChange={handleAdd}
      />

      {isLoading ? (
        <div className="flex justify-center py-6">
          <Loader2 className="size-5 animate-spin text-muted-foreground/40" />
        </div>
      ) : photos.length === 0 ? (
        <div className="flex flex-col items-center py-6 text-center opacity-40">
          <Images className="size-8 mb-2" strokeWidth={1} />
          <p className="text-[10px] font-black uppercase tracking-widest">
            Sin fotos — el palomar completo de un ejemplar
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {photos.map((photo) => (
            <div key={photo.id} className="relative group aspect-square rounded-xl overflow-hidden border border-white/10">
              <button
                onClick={() => setLightbox(photo)}
                className="size-full"
                aria-label="Ver foto"
              >
                <img
                  src={optimizedImageUrl(photo.url, 200) ?? photo.url}
                  alt="Foto del ejemplar"
                  className="size-full object-cover"
                  loading="lazy"
                />
              </button>
              {isActive && (
                <button
                  onClick={() => { void handleDelete(photo); }}
                  disabled={deletingId === photo.id}
                  aria-label="Eliminar foto"
                  className="absolute top-1.5 right-1.5 size-7 rounded-lg bg-black/60 backdrop-blur-sm text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                >
                  {deletingId === photo.id ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="size-3.5" />
                  )}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Lightbox */}
      <AnimatePresence>
        {lightbox && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] bg-black/90 flex items-center justify-center p-5"
            onClick={() => setLightbox(null)}
          >
            <img
              src={optimizedImageUrl(lightbox.url, 1200) ?? lightbox.url}
              alt="Foto del ejemplar"
              className="max-h-full max-w-full object-contain rounded-2xl"
            />
            <button
              onClick={() => setLightbox(null)}
              aria-label="Cerrar"
              className="absolute top-5 right-5 size-10 rounded-xl glass-card flex items-center justify-center"
            >
              <X className="size-5" />
            </button>
            <p className="absolute bottom-6 text-[9px] font-black uppercase tracking-widest text-white/50">
              {new Date(lightbox.createdAt).toLocaleDateString('es-ES')}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
