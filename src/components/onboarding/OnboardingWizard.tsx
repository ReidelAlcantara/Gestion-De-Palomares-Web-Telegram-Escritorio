// ============================================
// ONBOARDING WIZARD - PalomaGest
// ============================================
// Wizard guiado post-registro. 5 pasos:
// 1. Bienvenida
// 2. Configurar colores de palomas
// 3. Configurar razas
// 4. Cargar datos iniciales (seed)
// 5. Listo → Dashboard
// ============================================
'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Palette, Feather, Pill, CheckCircle2, ChevronRight,
  Loader2, Sparkles, ArrowRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAppStore } from '@/store/app-store';
import { apiFetch } from '@/lib/api';
import { isOnline } from '@/lib/platform';
import { catalogCreate, type CatalogListType } from '@/lib/sync/catalog';
import { SEED_BASE_LISTS } from '@/lib/seed-data';
import { haptic } from '@/lib/haptics';
import { toast } from 'sonner';
import { markOnboardingCompleted } from '@/lib/flow';
import { useAuth } from '@/components/providers/AuthProvider';

type Step = 'welcome' | 'colors' | 'breeds' | 'seed' | 'done';

const STEPS: { id: Step; label: string; icon: any; color: string }[] = [
  { id: 'welcome', label: 'Bienvenida', icon: Sparkles, color: 'oklch(0.65 0.29 350)' },
  { id: 'colors', label: 'Colores', icon: Palette, color: 'oklch(0.78 0.18 200)' },
  { id: 'breeds', label: 'Razas', icon: Feather, color: 'oklch(0.55 0.25 295)' },
  { id: 'seed', label: 'Datos', icon: Pill, color: 'oklch(0.82 0.20 85)' },
  { id: 'done', label: 'Listo', icon: CheckCircle2, color: 'oklch(0.65 0.22 160)' },
];

export function OnboardingWizard({ onComplete }: { onComplete: () => void }) {
  const [step, setStep] = useState<Step>('welcome');
  const [loading, setLoading] = useState(false);
  const navigate = useAppStore((s) => s.navigate);
  const { user } = useAuth();
  const [colors, setColors] = useState<string[]>(['Blanco', 'Negro', 'Rojo', 'Gris', 'Azul']);
  const [newColor, setNewColor] = useState('');
  const [breeds, setBreeds] = useState<string[]>(['Racer', 'Mensajero', 'Deportivo']);
  const [newBreed, setNewBreed] = useState('');
  const stepIndex = STEPS.findIndex(s => s.id === step);

  const handleNext = () => { haptic.tick(); setStep(STEPS[stepIndex + 1].id); };
  const handleAddColor = () => { if (newColor.trim() && !colors.includes(newColor.trim())) { setColors([...colors, newColor.trim()]); setNewColor(''); haptic.light(); } };
  const handleAddBreed = () => { if (newBreed.trim() && !breeds.includes(newBreed.trim())) { setBreeds([...breeds, newBreed.trim()]); setNewBreed(''); haptic.light(); } };

  const handleSeed = async () => {
    setLoading(true); haptic.medium();
    try {
      // Fase C1 (v4.1.0): las listas del usuario viajan por el motor de
      // sync (espejo optimista + push/outbox) — el onboarding completo
      // funciona 100% offline. Antes llamaba directo al POST REST (y con
      // un body incompatible: {listType} en vez de {type}).
      let queuedOffline = false;
      const track = (r: { queued: boolean }) => { if (r.queued) queuedOffline = true; };
      // v4.2.0 (auditoría M-2a): deduplicar contra las listas BASE — los
      // defaults del wizard ('Blanco', 'Negro', 'Racer'…) ya están en
      // SEED_BASE_LISTS: sin esto el espejo acumulaba dos filas (ids
      // distintos) por cada valor duplicado y los dropdowns mostraban
      // repetidos hasta el primer pull
      const seedValues = new Set<string>();
      for (const items of Object.values(SEED_BASE_LISTS)) {
        for (const item of items) seedValues.add(item.value);
      }
      const userColors = colors.filter((c) => !seedValues.has(c.trim()));
      const userBreeds = breeds.filter((b) => !seedValues.has(b.trim()));
      for (const color of userColors) track(await catalogCreate('colors', color));
      for (const breed of userBreeds) track(await catalogCreate('breeds', breed));

      // Datos base (vademécum, climas, categorías, frecuencias): con red
      // → 1 request a /api/seed; sin red → las mismas listas encoladas
      // como ops de catálogo (se aplican al reconectar, en batches FIFO)
      let seededOnline = false;
      if (isOnline()) {
        try {
          const res = await apiFetch('/api/seed', { method: 'POST' });
          seededOnline = res.ok;
        } catch {
          // La red cayó a mitad: caer a la siembra offline
        }
      }
      if (!seededOnline) {
        for (const [listType, items] of Object.entries(SEED_BASE_LISTS)) {
          for (const item of items) {
            track(await catalogCreate(listType as CatalogListType, item.value));
          }
        }
      }

      haptic.success();
      toast.success(
        queuedOffline
          ? 'Configuración guardada offline — se sincronizará al reconectar'
          : 'Configuración guardada'
      );
      setStep('done');
    } catch { toast.error('Error al guardar'); } finally { setLoading(false); }
  };

  const handleFinish = () => {
    haptic.success();
    markOnboardingCompleted(user?.id);
    onComplete(); navigate('dashboard');
  };

  return (
    <div className="fixed inset-0 z-[150] bg-background overflow-y-auto no-scrollbar">
      <div className="absolute inset-0 aurora-bg opacity-50 pointer-events-none" />
      <div className="relative z-10 min-h-screen flex flex-col items-center justify-center p-6 max-w-md mx-auto">
        {/* Progress bar */}
        <div className="w-full flex items-center gap-2 mb-8">
          {STEPS.map((s, i) => {
            const StepIcon = s.icon;
            const isDone = i < stepIndex; const isCurrent = i === stepIndex;
            return (
              <div key={s.id} className="flex items-center flex-1">
                <div className="size-8 rounded-xl flex items-center justify-center shrink-0 transition-all duration-300"
                  style={{ background: isDone || isCurrent ? `${s.color.replace(')', ' / 0.2)')}` : 'oklch(0.22 0.02 280 / 0.5)', boxShadow: isCurrent ? `0 0 15px -3px ${s.color.replace(')', ' / 0.5)')}` : 'none', border: isCurrent ? `1px solid ${s.color.replace(')', ' / 0.4)')}` : 'none' }}>
                  {isDone ? <CheckCircle2 className="size-4" style={{ color: s.color }} /> : <StepIcon className="size-4" style={{ color: isCurrent ? s.color : 'oklch(0.65 0.04 280 / 0.5)' }} />}
                </div>
                {i < STEPS.length - 1 && <div className="flex-1 h-0.5 mx-1 rounded-full transition-all duration-300" style={{ background: isDone ? s.color : 'oklch(0.22 0.02 280 / 0.3)' }} />}
              </div>
            );
          })}
        </div>

        <AnimatePresence mode="wait">
          {step === 'welcome' && (
            <motion.div key="welcome" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="w-full glass-card-premium rounded-3xl p-8 text-center holo-border">
              {/* Icono oficial de la app — el mismo que la APK Android */}
              <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 15 }} className="size-20 mx-auto mb-6 rounded-3xl bg-gradient-to-br from-primary to-secondary p-1 shadow-2xl shadow-primary/30 flex items-center justify-center">
                <img src="/icons/icon-512.png" alt="PalomaGest" className="size-full rounded-[1.8rem] object-cover border border-white/20" draggable={false} />
              </motion.div>
              <h2 className="text-2xl font-black text-foreground uppercase tracking-tighter mb-2">¡Bienvenido a PalomaGest!</h2>
              <p className="text-xs text-muted-foreground leading-relaxed mb-6">Vamos a configurar tu palomar en 3 pasos simples. Menos de 2 minutos.</p>
              <div className="space-y-2 text-left mb-6">
                {[{ icon: Palette, text: 'Configurar colores de tus palomas' }, { icon: Feather, text: 'Configurar razas' }, { icon: Pill, text: 'Cargar enfermedades y medicamentos base' }].map((item, i) => (
                  <div key={i} className="flex items-center gap-3 p-2 rounded-xl bg-background/30"><item.icon className="size-4 text-primary shrink-0" /><span className="text-xs font-bold text-foreground/80">{item.text}</span></div>
                ))}
              </div>
              <Button onClick={handleNext} className="w-full btn-neon text-white font-black uppercase tracking-widest text-xs h-12 rounded-2xl">Comenzar <ChevronRight className="size-4 ml-1" /></Button>
            </motion.div>
          )}

          {step === 'colors' && (
            <motion.div key="colors" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="w-full glass-card-premium rounded-3xl p-6 space-y-4">
              <div className="text-center"><Palette className="size-8 text-primary mx-auto mb-2" /><h2 className="text-lg font-black text-foreground uppercase tracking-tight">Colores de Palomas</h2><p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest opacity-50">Personaliza los colores que usarás</p></div>
              <div className="flex gap-2"><Input value={newColor} onChange={e => setNewColor(e.target.value)} placeholder="Ej: Moteado" onKeyDown={e => e.key === 'Enter' && handleAddColor()} className="bg-background/50 flex-1" /><Button onClick={handleAddColor} size="sm" className="btn-neon text-white">Agregar</Button></div>
              <div className="flex flex-wrap gap-2 min-h-[80px]">
                {colors.map((color, i) => (
                  <motion.div key={color} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: i * 0.05 }} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary/10 border border-primary/20">
                    <span className="text-[10px] font-black text-foreground">{color}</span>
                    <button onClick={() => setColors(colors.filter(c => c !== color))} className="text-muted-foreground hover:text-destructive"><span className="text-[10px]">✕</span></button>
                  </motion.div>
                ))}
              </div>
              <p className="text-[9px] text-muted-foreground text-center opacity-50">{colors.length} colores. Cambiables después en Configuración.</p>
              <Button onClick={handleNext} className="w-full btn-neon text-white font-black uppercase tracking-widest text-xs h-12 rounded-2xl">Siguiente <ChevronRight className="size-4 ml-1" /></Button>
            </motion.div>
          )}

          {step === 'breeds' && (
            <motion.div key="breeds" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="w-full glass-card-premium rounded-3xl p-6 space-y-4">
              <div className="text-center"><Feather className="size-8 text-secondary mx-auto mb-2" /><h2 className="text-lg font-black text-foreground uppercase tracking-tight">Razas</h2><p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest opacity-50">Las razas que manejas</p></div>
              <div className="flex gap-2"><Input value={newBreed} onChange={e => setNewBreed(e.target.value)} placeholder="Ej: Buchón" onKeyDown={e => e.key === 'Enter' && handleAddBreed()} className="bg-background/50 flex-1" /><Button onClick={handleAddBreed} size="sm" className="btn-neon text-white">Agregar</Button></div>
              <div className="flex flex-wrap gap-2 min-h-[80px]">
                {breeds.map((breed, i) => (
                  <motion.div key={breed} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: i * 0.05 }} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-secondary/10 border border-secondary/20">
                    <span className="text-[10px] font-black text-foreground">{breed}</span>
                    <button onClick={() => setBreeds(breeds.filter(b => b !== breed))} className="text-muted-foreground hover:text-destructive"><span className="text-[10px]">✕</span></button>
                  </motion.div>
                ))}
              </div>
              <p className="text-[9px] text-muted-foreground text-center opacity-50">{breeds.length} razas. Cambiables después.</p>
              <Button onClick={handleNext} className="w-full btn-neon text-white font-black uppercase tracking-widest text-xs h-12 rounded-2xl">Siguiente <ChevronRight className="size-4 ml-1" /></Button>
            </motion.div>
          )}

          {step === 'seed' && (
            <motion.div key="seed" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="w-full glass-card-premium rounded-3xl p-6 space-y-4 text-center">
              <Pill className="size-8 text-amber-500 mx-auto mb-2" />
              <h2 className="text-lg font-black text-foreground uppercase tracking-tight">Datos Iniciales</h2>
              <p className="text-xs text-muted-foreground leading-relaxed mb-4">Cargaremos automáticamente enfermedades, medicamentos, climas y categorías comunes.</p>
              <div className="space-y-2 text-left">
                {['9 enfermedades comunes (Tricomoniasis, Coccidiosis, etc.)', '11 medicamentos (Metronidazol, Doxiciclina, etc.)', '8 condiciones climáticas', '7 categorías de artículos', '6 frecuencias de tratamiento'].map((item, i) => (
                  <div key={i} className="flex items-center gap-2 p-2 rounded-xl bg-background/30"><CheckCircle2 className="size-3.5 text-success shrink-0" /><span className="text-[10px] font-bold text-foreground/80">{item}</span></div>
                ))}
              </div>
              <div className="p-3 rounded-2xl bg-amber-500/5 border border-amber-500/10"><p className="text-[9px] font-bold text-amber-500 uppercase tracking-widest">💡 También guardaremos tus {colors.length} colores y {breeds.length} razas.</p></div>
              <Button onClick={handleSeed} disabled={loading} className="w-full btn-neon text-white font-black uppercase tracking-widest text-xs h-12 rounded-2xl">{loading ? <><Loader2 className="size-4 animate-spin mr-2" /> Guardando...</> : <>Guardar y Cargar <CheckCircle2 className="size-4 ml-2" /></>}</Button>
            </motion.div>
          )}

          {step === 'done' && (
            <motion.div key="done" initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="w-full glass-card-premium rounded-3xl p-8 text-center holo-border">
              <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 15 }} className="size-20 mx-auto mb-6 rounded-3xl bg-success/10 flex items-center justify-center text-success shadow-inner"><CheckCircle2 className="size-12" /></motion.div>
              <h2 className="text-2xl font-black text-foreground uppercase tracking-tighter mb-2 italic">¡Todo Listo!</h2>
              <p className="text-xs text-muted-foreground leading-relaxed mb-6">Tu palomar está configurado. Ya puedes registrar palomas, reproducciones, tratamientos y más.</p>
              <div className="grid grid-cols-3 gap-2 mb-6">
                <div className="glass-card p-2 rounded-xl text-center"><Palette className="size-4 text-primary mx-auto mb-1" /><p className="text-sm font-black text-foreground">{colors.length}</p><p className="text-[7px] font-black uppercase text-muted-foreground">Colores</p></div>
                <div className="glass-card p-2 rounded-xl text-center"><Feather className="size-4 text-secondary mx-auto mb-1" /><p className="text-sm font-black text-foreground">{breeds.length}</p><p className="text-[7px] font-black uppercase text-muted-foreground">Razas</p></div>
                <div className="glass-card p-2 rounded-xl text-center"><Pill className="size-4 text-amber-500 mx-auto mb-1" /><p className="text-sm font-black text-foreground">9+</p><p className="text-[7px] font-black uppercase text-muted-foreground">Datos</p></div>
              </div>
              <Button onClick={handleFinish} className="w-full btn-neon text-white font-black uppercase tracking-widest text-xs h-12 rounded-2xl">Ir al Dashboard <ArrowRight className="size-4 ml-2" /></Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
