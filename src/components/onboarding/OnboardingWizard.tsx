// ============================================
// ONBOARDING WIZARD - PalomaGest (v4.26.0)
// ============================================
// Tour de bienvenida con DOS modos:
//
//  · first-run — tras la pantalla de presentación (overlay de
//    AppShell): bienvenida + láminas explicativas de TODOS los
//    módulos (tour-content.ts) + configuración de listas (colores,
//    razas) + datos semilla → dashboard. Se muestra UNA vez por
//    usuario (flag TOUR_KEY) — también a los registrados antes de
//    esta versión (encargo del dueño: «aplica a la primera vez de
//    todos, incluso los que se encuentran registrados hoy»).
//
//  · replay — desde Configuración («Ver tutorial», pantalla 'tour'):
//    solo la parte explicativa (bienvenida + láminas + cierre). Sin
//    los pasos de setup ni seed: repetirlos re-siembraría catálogos
//    que el usuario ya tiene (y aunque hay deduplicación M-2a, no es
//    el propósito de un repaso). No marca flags: ya están.
//
// HISTORIA (por qué se movió de sitio): hasta v4.25.x este wizard se
// disparaba la primera vez que el usuario entraba al módulo
// Configuración (trigger en AppShell sobre currentScreen ===
// 'configuracion') y solo configuraba listas, sin explicar la app.
// Directriz v4.26.0: el tutorial va LUEGO de la presentación, con la
// explicación que ya tenía MÁS una lámina por módulo (cómo se
// registra una paloma, reproducción, tratamientos, capturas,
// competiciones…), termina en el dashboard y no vuelve a salir salvo
// replay desde Configuración.
// ============================================
'use client';

import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Palette, Feather, Pill, CheckCircle2, ChevronRight,
  Loader2, Sparkles, ArrowRight, SkipForward,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAppStore } from '@/store/app-store';
import { apiFetch } from '@/lib/api';
import { isOnline } from '@/lib/platform';
import { catalogCreate, type CatalogListType } from '@/lib/sync/catalog';
import { SEED_BASE_LISTS } from '@/lib/seed-data';
import { TOUR_SLIDES } from '@/lib/tour-content';
import { haptic } from '@/lib/haptics';
import { toast } from 'sonner';
import { markOnboardingCompleted, markTourCompleted } from '@/lib/flow';
import { useAuth } from '@/components/providers/AuthProvider';

export type WizardMode = 'first-run' | 'replay';

/** Paso del wizard: la lámina de tour se instancia por índice. */
interface WizardStep {
  key: string;
  kind: 'welcome' | 'tour' | 'colors' | 'breeds' | 'seed' | 'done';
  tourIndex?: number;
}

const slideVariants = {
  enter: { x: 40, opacity: 0 },
  center: { x: 0, opacity: 1 },
  exit: { x: -40, opacity: 0 },
};

export function OnboardingWizard({
  mode,
  onComplete,
}: {
  /** first-run: tour + setup + seed. replay: solo explicación. */
  mode: WizardMode;
  /** Aviso al contenedor (overlay) de que el wizard terminó. */
  onComplete: () => void;
}) {
  // La lista de pasos depende del modo: el setup/seed vive SOLO en
  // la primera vez (repetirlo re-siembraría catálogos existentes).
  const steps: WizardStep[] = useMemo(() => {
    const base: WizardStep[] = [{ key: 'welcome', kind: 'welcome' }];
    TOUR_SLIDES.forEach((_, i) => base.push({ key: `tour-${i}`, kind: 'tour', tourIndex: i }));
    if (mode === 'first-run') {
      base.push({ key: 'colors', kind: 'colors' });
      base.push({ key: 'breeds', kind: 'breeds' });
      base.push({ key: 'seed', kind: 'seed' });
    }
    base.push({ key: 'done', kind: 'done' });
    return base;
  }, [mode]);

  const [stepIdx, setStepIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const navigate = useAppStore((s) => s.navigate);
  const { user } = useAuth();
  const [colors, setColors] = useState<string[]>(['Blanco', 'Negro', 'Rojo', 'Gris', 'Azul']);
  const [newColor, setNewColor] = useState('');
  const [breeds, setBreeds] = useState<string[]>(['Racer', 'Mensajero', 'Deportivo']);
  const [newBreed, setNewBreed] = useState('');
  const step = steps[stepIdx];
  const isDone = step.kind === 'done';

  const handleNext = () => {
    haptic.tick();
    setStepIdx((i) => Math.min(i + 1, steps.length - 1));
  };
  const handlePrev = () => {
    haptic.tick();
    setStepIdx((i) => Math.max(i - 1, 0));
  };

  /**
   * Cierre del wizard: en first-run marca los flags (tour y
   * onboarding clásico) — el encargo es «no se presenta más a no ser
   * que el usuario lo reproduzca desde Configuración». En replay no
   * se toca nada (ya están marcados).
   */
  const handleFinish = () => {
    haptic.success();
    if (mode === 'first-run') {
      markOnboardingCompleted(user?.id);
      markTourCompleted(user?.id);
    }
    onComplete();
    navigate('dashboard');
  };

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
      handleNext();
    } catch { toast.error('Error al guardar'); } finally { setLoading(false); }
  };

  return (
    <div className="fixed inset-0 z-[150] bg-background overflow-y-auto no-scrollbar">
      <div className="absolute inset-0 aurora-bg opacity-50 pointer-events-none" />
      <div className="relative z-10 min-h-screen flex flex-col items-center justify-center p-6 max-w-md mx-auto">
        {/* Cabecera: contador de paso + omitir (en replay el cierre
            también es «Omitir»: no hay flags que marcar) */}
        <div className="w-full flex items-center justify-between mb-6">
          <span className="text-[9px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-50">
            {mode === 'replay' ? 'Tutorial de la app' : 'Manual de inicio'}
          </span>
          <span className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-40">
            Paso {stepIdx + 1} / {steps.length}
          </span>
          {!isDone && (
            <button onClick={handleFinish} className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-muted-foreground hover:text-primary transition-colors">
              Omitir <SkipForward className="size-3" />
            </button>
          )}
        </div>

        {/* Barra de progreso lineal (los nodos con icono no escalaban
            a 13 pasos; una lámina por módulo + setup los supera) */}
        <div className="w-full h-1 rounded-full bg-muted/30 overflow-hidden mb-8">
          <motion.div
            className="h-full rounded-full"
            style={{
              background: 'linear-gradient(90deg, oklch(0.65 0.29 350), oklch(0.78 0.18 200), oklch(0.55 0.25 295))',
              boxShadow: '0 0 10px oklch(0.65 0.29 350 / 0.6)',
            }}
            animate={{ width: `${((stepIdx + 1) / steps.length) * 100}%` }}
            transition={{ type: 'tween', ease: 'easeInOut', duration: 0.3 }}
          />
        </div>

        <AnimatePresence mode="wait">
          {step.kind === 'welcome' && (
            <motion.div key="welcome" initial={slideVariants.enter} animate={slideVariants.center} exit={slideVariants.exit} className="w-full glass-card-premium rounded-3xl p-8 text-center holo-border">
              {/* Icono oficial de la app — el mismo que la APK Android */}
              <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 15 }} className="size-20 mx-auto mb-6 rounded-full bg-gradient-to-br from-primary to-secondary p-1 shadow-2xl shadow-primary/30 flex items-center justify-center">
                <img src="/icons/icon-512.png" alt="PalomaGest" className="size-full rounded-full object-cover border border-white/20" draggable={false} />
              </motion.div>
              <h2 className="text-2xl font-black text-foreground uppercase tracking-tighter mb-2">
                {mode === 'replay' ? 'Tutorial de PalomaGest' : '¡Bienvenido a PalomaGest!'}
              </h2>
              <p className="text-xs text-muted-foreground leading-relaxed mb-6">
                {mode === 'replay'
                  ? 'Un repaso por todos los módulos de la app. Menos de 2 minutos.'
                  : `Un recorrido por los ${TOUR_SLIDES.length} módulos de la app${mode === 'first-run' ? ' y la configuración inicial de tu palomar' : ''}. Menos de 3 minutos.`}
              </p>
              <div className="space-y-2 text-left mb-6">
                {TOUR_SLIDES.slice(0, 3).map((s) => (
                  <div key={s.moduleId} className="flex items-center gap-3 p-2 rounded-xl bg-background/30">
                    <s.icon className="size-4 shrink-0" />
                    <span className="text-xs font-bold text-foreground/80">{s.title.split('—')[0].trim()}</span>
                  </div>
                ))}
                <div className="text-center text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50 pt-1">
                  …y {TOUR_SLIDES.length - 3} módulos más{mode === 'first-run' ? ' + tu configuración' : ''}
                </div>
              </div>
              <Button onClick={handleNext} className="w-full btn-neon text-white font-black uppercase tracking-widest text-xs h-12 rounded-2xl">
                Comenzar <ChevronRight className="size-4 ml-1" />
              </Button>
            </motion.div>
          )}

          {step.kind === 'tour' && step.tourIndex !== undefined && (() => {
            const slide = TOUR_SLIDES[step.tourIndex];
            const TourIcon = slide.icon;
            return (
              <motion.div key={step.key} initial={slideVariants.enter} animate={slideVariants.center} exit={slideVariants.exit} className="w-full glass-card-premium rounded-3xl p-8 text-center">
                <motion.div
                  initial={{ scale: 0, rotate: -30 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: 'spring', stiffness: 200, damping: 18 }}
                  className={`inline-flex items-center justify-center size-24 rounded-[2rem] ${slide.bg} mb-6 shadow-inner`}
                >
                  <TourIcon className={`size-12 ${slide.color}`} strokeWidth={1.5} />
                </motion.div>
                <h2 className="text-xl font-black uppercase tracking-tighter leading-tight italic mb-4">{slide.title}</h2>
                <p className="text-xs font-bold text-muted-foreground leading-relaxed max-w-[260px] mx-auto opacity-80">{slide.description}</p>
                {/* Progreso dentro del bloque de módulos */}
                <div className="flex items-center justify-center gap-1.5 mt-8">
                  {TOUR_SLIDES.map((s, i) => (
                    <div
                      key={s.moduleId}
                      className="h-1.5 rounded-full bg-primary transition-all"
                      style={{ width: i === step.tourIndex ? 24 : 6, opacity: i === step.tourIndex ? 1 : 0.2 }}
                    />
                  ))}
                </div>
                {/* Avance (mismo CTA del pie de lámina que el resto de
                    pasos — sin esto el tour quedaba sin salida) */}
                <Button onClick={handleNext} className="w-full btn-neon text-white font-black uppercase tracking-widest text-xs h-12 rounded-2xl mt-8">
                  Siguiente <ChevronRight className="size-4 ml-1" />
                </Button>
              </motion.div>
            );
          })()}

          {step.kind === 'colors' && (
            <motion.div key="colors" initial={slideVariants.enter} animate={slideVariants.center} exit={slideVariants.exit} className="w-full glass-card-premium rounded-3xl p-6 space-y-4">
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

          {step.kind === 'breeds' && (
            <motion.div key="breeds" initial={slideVariants.enter} animate={slideVariants.center} exit={slideVariants.exit} className="w-full glass-card-premium rounded-3xl p-6 space-y-4">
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

          {step.kind === 'seed' && (
            <motion.div key="seed" initial={slideVariants.enter} animate={slideVariants.center} exit={slideVariants.exit} className="w-full glass-card-premium rounded-3xl p-6 space-y-4 text-center">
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

          {isDone && (
            <motion.div key="done" initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="w-full glass-card-premium rounded-3xl p-8 text-center holo-border">
              <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 15 }} className="size-20 mx-auto mb-6 rounded-3xl bg-success/10 flex items-center justify-center text-success shadow-inner"><CheckCircle2 className="size-12" /></motion.div>
              <h2 className="text-2xl font-black text-foreground uppercase tracking-tighter mb-2 italic">
                {mode === 'replay' ? '¡Recorrido completo!' : '¡Todo Listo!'}
              </h2>
              <p className="text-xs text-muted-foreground leading-relaxed mb-6">
                {mode === 'replay'
                  ? 'Ya conoces todos los módulos de PalomaGest. Puedes repetir este tutorial desde Configuración cuando quieras.'
                  : 'Ya conoces la app y tu palomar está configurado. Puedes repetir este tutorial desde Configuración cuando quieras.'}
              </p>
              {mode === 'first-run' && (
                <div className="grid grid-cols-3 gap-2 mb-6">
                  <div className="glass-card p-2 rounded-xl text-center"><Palette className="size-4 text-primary mx-auto mb-1" /><p className="text-sm font-black text-foreground">{colors.length}</p><p className="text-[7px] font-black uppercase text-muted-foreground">Colores</p></div>
                  <div className="glass-card p-2 rounded-xl text-center"><Feather className="size-4 text-secondary mx-auto mb-1" /><p className="text-sm font-black text-foreground">{breeds.length}</p><p className="text-[7px] font-black uppercase text-muted-foreground">Razas</p></div>
                  <div className="glass-card p-2 rounded-xl text-center"><Pill className="size-4 text-amber-500 mx-auto mb-1" /><p className="text-sm font-black text-foreground">9+</p><p className="text-[7px] font-black uppercase text-muted-foreground">Datos</p></div>
                </div>
              )}
              <Button onClick={handleFinish} className="w-full btn-neon text-white font-black uppercase tracking-widest text-xs h-12 rounded-2xl">Ir al Dashboard <ArrowRight className="size-4 ml-2" /></Button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Navegación atrás (la principal es el botón del pie de cada
            lámina; atrás solo cuando no es la primera) */}
        {stepIdx > 0 && !isDone && (
          <button onClick={handlePrev} className="mt-6 flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors" aria-label="Paso anterior">
            <ChevronRight className="size-3 rotate-180" /> Atrás
          </button>
        )}
      </div>
    </div>
  );
}
