// ============================================
// REGISTER SCREEN "STATIFY ONBOARDING" - PalomaGest
// El inicio del viaje hacia la gestión inteligente.
// ============================================
'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MapPin, Camera, User, Building2, ChevronRight, Sparkles, ShieldCheck, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { useAppStore } from '@/store/app-store';
import { useTelegram } from '@/components/providers/TelegramProvider';
import { apiFetch } from '@/lib/api';

const staggerContainer = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.1, delayChildren: 0.2 } },
};

const staggerItem = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: 'easeOut' as const } },
};

export function RegisterScreen() {
  // username: null = "sin editar" → se deriva el default de Telegram
  // en el render (patrón de valor por defecto, sin effect)
  const [usernameInput, setUsernameInput] = useState<string | null>(null);
  const [loftName, setLoftName] = useState('');
  const [location, setLocation] = useState('');

  const { user: telegramUser, initData, isReady } = useTelegram();
  const setUserData = useAppStore((s) => s.setUserData);
  const setRegistered = useAppStore((s) => s.setRegistered);
  const navigate = useAppStore((s) => s.navigate);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Valores derivados de Telegram (sin estado propio):
  //  - username efectivo = lo escrito por el usuario, o el default de Telegram
  //  - photoUrl = foto del usuario de Telegram (no editable aquí)
  const defaultUsername =
    telegramUser && isReady
      ? telegramUser.firstName || telegramUser.username || `User_${telegramUser.id.toString().slice(-4)}`
      : '';
  const username = usernameInput ?? defaultUsername;
  const photoUrl = telegramUser?.photoUrl ?? null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) return;
    setSubmitting(true);
    setError(null);

    try {
      if (!initData) {
        setError('Acceso denegado. Abre desde Telegram.');
        return;
      }

      // apiFetch: resuelve URL absoluta del backend fuera del navegador (APK)
      const res = await apiFetch('/api/auth/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          initData,
          username: username.trim(),
          loftName: loftName.trim() || null,
          location: location.trim() || null,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || 'Error en autenticación');
        return;
      }

      await apiFetch('/api/seed', { method: 'POST' });

      setUserData({
        loftName: loftName.trim() || null,
        username: username.trim(),
        loftPhoto: photoUrl,
        location: location.trim() || null,
      });
      setRegistered(true);
      navigate('dashboard');
    } catch {
      setError('Error de conexión crítica.');
    } finally {
      setSubmitting(false);
    }
  };

  const isValid = username.trim().length > 0;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="min-h-screen bg-background flex flex-col p-6 relative overflow-hidden"
    >
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      {/* Dynamic Background Elements */}
      <div className="absolute top-0 right-0 size-80 bg-primary/10 rounded-full blur-[50px] -mr-40 -mt-40" />
      <div className="absolute bottom-0 left-0 size-80 bg-secondary/10 rounded-full blur-[50px] -ml-40 -mb-40" />

      <motion.div 
        variants={staggerContainer} initial="hidden" animate="show"
        className="flex-1 flex flex-col items-center justify-center max-w-sm mx-auto w-full relative z-10"
      >
        {/* Logo Section */}
        <motion.div variants={staggerItem} className="text-center mb-10">
          {/* Icono oficial de la app — el mismo que la APK Android */}
          <div className="inline-flex items-center justify-center size-20 rounded-[2.2rem] bg-gradient-to-br from-primary to-secondary p-1 mb-6 shadow-2xl shadow-primary/20">
             <img src="/icons/icon-512.png" alt="PalomaGest" className="size-full rounded-[2rem] object-cover border border-white/20" draggable={false} />
          </div>
          <h1 className="text-3xl font-black tracking-tighter uppercase leading-none">
            Configurar Palomar
          </h1>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-50 mt-3">
             Paso Final • Identidad Digital
          </p>
        </motion.div>

        {/* Profile Card Form */}
        <motion.form 
          variants={staggerItem}
          onSubmit={handleSubmit}
          className="w-full glass-card p-8 rounded-[3rem] space-y-6 shadow-2xl border-white/10"
        >
          {/* Avatar Area */}
          <div className="flex flex-col items-center gap-3">
             <div className="relative group p-1.5 rounded-full bg-gradient-to-br from-primary via-primary/30 to-background shadow-lg shadow-primary/10">
                <Avatar className="size-24 border-2 border-background">
                   <AvatarImage src={photoUrl || undefined} />
                   <AvatarFallback className="bg-muted text-muted-foreground">
                      <User className="size-10" />
                   </AvatarFallback>
                </Avatar>
                <div className="absolute inset-1.5 rounded-full border-2 border-white/20 pointer-events-none" />
                <div className="absolute bottom-0 right-0 size-8 rounded-2xl bg-primary text-white flex items-center justify-center shadow-lg border-2 border-background">
                   <Camera className="size-4" />
                </div>
             </div>
             <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground text-center">Foto Sync desde Telegram</p>
          </div>

          <Separator className="bg-white/5" />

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
                      value={username} onChange={e => setUsernameInput(e.target.value)} 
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
                  <span>Inicializar</span>
                  <ChevronRight className="size-5 group-hover:translate-x-1 transition-transform" />
               </div>
             )}
          </Button>
        </motion.form>

        {/* Trust Badge */}
        <motion.div variants={staggerItem} className="mt-8 flex items-center gap-2 opacity-30">
           <ShieldCheck className="size-3" />
           <span className="text-[8px] font-black uppercase tracking-[0.3em]">Ambiente Seguro & Protegido</span>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}
