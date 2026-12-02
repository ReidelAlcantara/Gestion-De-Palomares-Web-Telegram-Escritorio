// ============================================
// LOFT SETUP SCREEN "CONFIGURAR PALOMAR" - PalomaGest (v4.0.0)
// Paso 2 del onboarding: la cuenta YA existe (paso 1 = AccountScreen);
// aquí se configura el palomar:
//   - LOGO: imagen elegida por el usuario (galería/cámara) → /api/upload
//     (Cloudinary) → URL persistida en el perfil. Ya NO se usa la foto
//     de la cuenta de Telegram como logo.
//   - Nombre del palomar, nombre de usuario (editable) y ubicación.
//
// Al guardar: PUT /api/settings/profile → flag local de completado →
// wizard de listas/datos (pantalla 'configuracion') → dashboard.
//
// Reutiliza el diseño glassmorphism de la antigua RegisterScreen.
// ============================================
'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  MapPin, Camera, User, Building2, ChevronRight, Loader2, ImageIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAppStore } from '@/store/app-store';
import { useAuth } from '@/components/providers/AuthProvider';
import { apiFetch } from '@/lib/api';
import { prepareImageForUpload } from '@/lib/image-resize';
import { haptic } from '@/lib/haptics';
import { toast } from 'sonner';
import { markLoftSetupDone } from '@/lib/flow';
import { SafeImage } from '@/components/ui/SafeImage';

const staggerContainer = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.1, delayChildren: 0.15 } },
};

const staggerItem = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: 'easeOut' as const } },
};

export function LoftSetupScreen() {
  const [loftName, setLoftName] = useState('');
  const [username, setUsername] = useState('');
  const [location, setLocation] = useState('');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { user } = useAuth();
  const setUserData = useAppStore((s) => s.setUserData);
  const setRegistered = useAppStore((s) => s.setRegistered);
  const navigate = useAppStore((s) => s.navigate);
  // v4.3.1 (auditoría): espejo del store para el loftPhoto ya guardado
  // (fallback si el GET del perfil falla sin conexión)
  const existingLoftPhoto = useAppStore((s) => s.userData?.loftPhoto) ?? null;
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Pre-rellenar desde el perfil autenticado (cuenta creada en paso 1
  // o datos existentes del servidor). El logo NO se hereda de Telegram:
  // el usuario elige el suyo.
  // v4.3.1 (auditoría): también se carga el loftPhoto existente — antes,
  // guardar sin subir imagen nueva enviaba loftPhoto ausente → el backend
  // lo ponía a null y el usuario perdía su logo en un simple re-guardado.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch('/api/settings/profile');
        if (res.ok && !cancelled) {
          const data = await res.json();
          setLoftName((prev) => prev || data.loftName || '');
          setUsername((prev) => prev || data.username || '');
          setLocation((prev) => prev || data.location || '');
          // Preservar el logo existente si el usuario no elige uno nuevo
          if (data.loftPhoto) {
            setLogoUrl((prev) => prev || data.loftPhoto);
          }
        }
      } catch {
        // Sin conexión: seguimos con lo que haya en el store local
        if (existingLoftPhoto) {
          setLogoUrl((prev) => prev || existingLoftPhoto);
        }
      }
    })();
    return () => { cancelled = true; };
    // existingLoftPhoto: solo se lee una vez al montar (fallback offline);
    // se omite de las deps para no re-disparar el efecto con el store
  }, []);

  // ============================================
  // Logo del palomar: picker de archivo → Cloudinary (/api/upload)
  // ============================================
  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('El logo debe ser una imagen');
      return;
    }
    const localPreview = URL.createObjectURL(file);
    setLogoPreview(localPreview);
    // v4.2.0 (auditoría B6): revocar el blob URL anterior (fuga menor
    // de memoria por intento de subida)
    const prev = logoPreview;
    if (prev?.startsWith('blob:')) URL.revokeObjectURL(prev);
    setUploadingLogo(true);
    setError(null);
    try {
      // Fase 3 (PG-23): procesar la imagen ANTES de subir (reduce fotos de
      // cámara en el cliente; ante cualquier fallo, original intacto)
      const prepared = await prepareImageForUpload(file);
      const reader = new FileReader();
      const base64 = await new Promise<string>((resolve, reject) => {
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('read-error'));
        reader.readAsDataURL(prepared.blob);
      });
      const res = await apiFetch('/api/upload', {
        method: 'POST',
        // P0-I3: subida de imagen (base64) — fuera del timeout de 30 s
        // por defecto; redes móviles lentas necesitan margen
        signal: AbortSignal.timeout(120_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: base64, filename: `loft-${Date.now()}` }),
      });
      if (res.ok) {
        const data = await res.json();
        setLogoUrl(data.url);
        haptic.light();
        toast.success('Logo del palomar listo');
      } else {
        setLogoPreview(null);
        setError('No se pudo subir el logo. Revisa tu conexión.');
      }
    } catch {
      setLogoPreview(null);
      setError('No se pudo subir el logo. Revisa tu conexión.');
    } finally {
      setUploadingLogo(false);
    }
  };

  // ============================================
  // Guardar perfil del palomar → wizard → dashboard
  // ============================================
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) { setError('Tu identidad es obligatoria'); return; }
    if (uploadingLogo) { setError('Espera a que el logo termine de subir'); return; }
    setSubmitting(true);
    setError(null);
    try {
      const body: Record<string, string | null> = {
        username: username.trim(),
        loftName: loftName.trim() || null,
        location: location.trim() || null,
        // v4.3.1 (auditoría): sin imagen nueva se envía el loftPhoto
        // EXISTENTE (logoUrl se inicializa con el del perfil) — antes,
        // al omitir el campo, el PUT no lo tocaba pero el store local
        // quedaba con loftPhoto: null tras guardar
        ...(logoUrl ? { loftPhoto: logoUrl } : {}),
      };
      const res = await apiFetch('/api/settings/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Error al guardar el palomar');
        return;
      }

      // Datos semilla solo si es una cuenta nueva (sin palomar previo)
      if (!user?.loftName) {
        try { await apiFetch('/api/seed', { method: 'POST' }); } catch { /* no bloqueante */ }
      }

      setUserData({
        loftName: loftName.trim() || null,
        username: username.trim(),
        loftPhoto: logoUrl,
        location: location.trim() || null,
      });
      setRegistered(true);
      markLoftSetupDone(user?.id);
      haptic.success();
      // 'configuracion' dispara el OnboardingWizard (colores/razas/datos)
      // si aún no se completó; su botón final lleva al dashboard.
      navigate('configuracion');
    } catch {
      setError('Error de conexión crítica.');
    } finally {
      setSubmitting(false);
    }
  };

  const isValid = username.trim().length > 0 && !uploadingLogo;
  const shownLogo = logoPreview || logoUrl;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="min-h-screen bg-background flex flex-col p-6 relative overflow-hidden"
    >
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      <div className="absolute top-0 right-0 size-80 bg-primary/10 rounded-full blur-[50px] -mr-40 -mt-40" />
      <div className="absolute bottom-0 left-0 size-80 bg-secondary/10 rounded-full blur-[50px] -ml-40 -mb-40" />

      <motion.div
        variants={staggerContainer} initial="hidden" animate="show"
        className="flex-1 flex flex-col items-center justify-center max-w-sm mx-auto w-full relative z-10 py-10"
      >
        {/* Logo Section */}
        <motion.div variants={staggerItem} className="text-center mb-8">
          <h1 className="text-3xl font-black tracking-tighter uppercase leading-none">
            Configurar Palomar
          </h1>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-50 mt-3">
            Paso 2 de 2 • Identidad del Palomar
          </p>
        </motion.div>

        {/* Profile Card Form */}
        <motion.form
          variants={staggerItem}
          onSubmit={handleSubmit}
          className="w-full glass-card p-8 rounded-[3rem] space-y-6 shadow-2xl border-white/10"
        >
          {/* Logo del palomar — elegido por el usuario */}
          <div className="flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="relative group p-1.5 rounded-full bg-gradient-to-br from-primary via-primary/30 to-background shadow-lg shadow-primary/10"
              aria-label="Elegir logo del palomar"
            >
              <div className="size-24 rounded-full overflow-hidden border-2 border-background bg-muted flex items-center justify-center">
                {shownLogo ? (
                  <SafeImage src={shownLogo} alt="Logo del palomar" className="size-full object-cover" />
                ) : uploadingLogo ? (
                  <Loader2 className="size-8 animate-spin text-primary" />
                ) : (
                  <ImageIcon className="size-8 text-muted-foreground" />
                )}
              </div>
              <div className="absolute inset-1.5 rounded-full border-2 border-white/20 pointer-events-none" />
              <div className="absolute bottom-0 right-0 size-8 rounded-2xl bg-primary text-white flex items-center justify-center shadow-lg border-2 border-background">
                <Camera className="size-4" />
              </div>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleLogoChange}
            />
            <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground text-center">
              {uploadingLogo ? 'Subiendo logo…' : 'Elige el logo de tu palomar'}
            </p>
          </div>

          {/* Fields */}
          <div className="space-y-5">
            <div className="space-y-2">
              <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Nombre del Palomar</Label>
              <div className="relative group">
                <Building2 className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                <Input
                  placeholder="Ej: Sky Kingdom Loft"
                  className="h-14 pl-12 rounded-2xl bg-background/50 border-none shadow-sm font-bold"
                  value={loftName} onChange={e => setLoftName(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Tu Identidad <span className="text-primary">*</span></Label>
              <div className="relative group">
                <User className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                <Input
                  placeholder="Nombre de Usuario"
                  required
                  className="h-14 pl-12 rounded-2xl bg-background/50 border-none shadow-sm font-bold"
                  value={username} onChange={e => setUsername(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Localización</Label>
              <div className="relative group">
                <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                <Input
                  placeholder="Ciudad, País"
                  className="h-14 pl-12 rounded-2xl bg-background/50 border-none shadow-sm font-bold"
                  value={location} onChange={e => setLocation(e.target.value)}
                />
              </div>
            </div>
          </div>

          {error && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-3 rounded-xl bg-destructive/10 text-destructive text-[10px] font-bold text-center uppercase tracking-widest">
              {error}
            </motion.div>
          )}

          <Button
            type="submit"
            disabled={!isValid || submitting}
            className="w-full h-16 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-[0.2em] shadow-xl shadow-primary/20 group"
          >
            {submitting ? <Loader2 className="size-5 animate-spin" /> : (
              <div className="flex items-center justify-center gap-2">
                <span>Inicializar Palomar</span>
                <ChevronRight className="size-5 group-hover:translate-x-1 transition-transform" />
              </div>
            )}
          </Button>
        </motion.form>
      </motion.div>
    </motion.div>
  );
}
