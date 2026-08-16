// ============================================
// COMPETICIONES SCREEN - PalomaGest
// Módulo de competiciones: listado, creación y resultados.
// ============================================
'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Trophy, Plus, Calendar, MapPin, ChevronRight, Loader2,
  Flag, Clock, Zap, Medal, Target, Activity, X, Award,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/store/app-store';
import { apiFetch } from '@/lib/api';
import { usePullToRefresh, PullIndicator } from '@/components/hooks/usePullToRefresh';
import { haptic } from '@/lib/haptics';
import { toast } from 'sonner';

interface CompetitionResult {
  id: string;
  pigeonId: string;
  position: number | null;
  time: string | null;
  speed: number | null;
  points: number;
  pigeon: { id: string; name: string; color: string; photo: string | null; role: string; sex: string };
}

interface Competition {
  id: string;
  name: string;
  type: string;
  status: string;
  date: string;
  location: string | null;
  distance: number | null;
  weather: string | null;
  notes: string | null;
  results: CompetitionResult[];
}

const TYPE_CONFIG: Record<string, { label: string; icon: any; color: string }> = {
  VELOCITY: { label: 'Velocidad', icon: Zap, color: 'oklch(0.65 0.29 350)' },
  DISTANCE: { label: 'Distancia', icon: Target, color: 'oklch(0.78 0.18 200)' },
  ENDURANCE: { label: 'Resistencia', icon: Activity, color: 'oklch(0.65 0.22 160)' },
  CATEGORY: { label: 'Categoría', icon: Medal, color: 'oklch(0.82 0.20 85)' },
  FREESTYLE: { label: 'Libre', icon: Flag, color: 'oklch(0.55 0.25 295)' },
};

const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  SCHEDULED: { label: 'Programada', color: 'bg-blue-500/10 text-blue-500' },
  IN_PROGRESS: { label: 'En Curso', color: 'bg-amber-500/10 text-amber-500' },
  COMPLETED: { label: 'Finalizada', color: 'bg-success/10 text-success' },
  CANCELLED: { label: 'Cancelada', color: 'bg-destructive/10 text-destructive' },
};

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function CompeticionesScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const [competitions, setCompetitions] = useState<Competition[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);

  // Form state
  const [formName, setFormName] = useState('');
  const [formType, setFormType] = useState('VELOCITY');
  const [formDate, setFormDate] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formDistance, setFormDistance] = useState('');
  const [formWeather, setFormWeather] = useState('');
  const [formNotes, setFormNotes] = useState('');

  const loadCompetitions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/competitions');
      if (res.ok) setCompetitions(await res.json());
    } catch { toast.error('Error al cargar competiciones'); }
    finally { setLoading(false); }
  }, []);

  const { pullDistance, isRefreshing, pullProps } = usePullToRefresh(loadCompetitions);

  useEffect(() => { loadCompetitions(); }, [loadCompetitions]);

  const handleCreate = async () => {
    if (!formName.trim() || !formDate) {
      toast.error('Nombre y fecha son obligatorios');
      return;
    }
    setSaving(true);
    haptic.medium();
    try {
      const res = await apiFetch('/api/competitions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formName, type: formType, date: formDate,
          location: formLocation || undefined, distance: formDistance || undefined,
          weather: formWeather || undefined, notes: formNotes || undefined,
        }),
      });
      if (res.ok) {
        haptic.success();
        toast.success('Competición creada');
        setShowForm(false);
        setFormName(''); setFormDate(''); setFormLocation('');
        setFormDistance(''); setFormWeather(''); setFormNotes('');
        await loadCompetitions();
      } else { haptic.error(); toast.error('Error al crear'); }
    } catch { haptic.error(); toast.error('Error de conexión'); }
    finally { setSaving(false); }
  };

  return (
    <div className="min-h-screen pb-32 relative" {...pullProps}>
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      <PullIndicator distance={pullDistance} refreshing={isRefreshing} />

      {/* Header */}
      <div className="px-5 sm:px-8 lg:px-12 pt-8 pb-4 relative z-10">
        <div className="flex items-center justify-between mb-6">
          <div className="space-y-0.5">
            <h1 className="text-2xl font-black text-foreground tracking-tighter uppercase flex items-center gap-2">
              Competiciones
              <Badge className="bg-amber-500/10 text-amber-500 border-none text-[8px] font-black px-1.5 py-0">NEW</Badge>
            </h1>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest opacity-50">Arena de Campeones</p>
          </div>
          <Button
            onClick={() => { haptic.tick(); setShowForm(!showForm); }}
            className="btn-neon text-white font-black text-[10px] uppercase tracking-widest rounded-xl h-10 px-4"
          >
            <Plus className="size-4 mr-1" />
            Nueva
          </Button>
        </div>

        {/* KPIs */}
        {!loading && competitions.length > 0 && (
          <div className="grid grid-cols-3 gap-3 mb-4">
            <div className="glass-card-premium p-3 rounded-2xl text-center">
              <Trophy className="size-5 text-amber-500 mx-auto mb-1" />
              <p className="text-xl font-black text-foreground">{competitions.length}</p>
              <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground">Total</p>
            </div>
            <div className="glass-card-premium p-3 rounded-2xl text-center">
              <Clock className="size-5 text-blue-500 mx-auto mb-1" />
              <p className="text-xl font-black text-foreground">{competitions.filter(c => c.status === 'SCHEDULED').length}</p>
              <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground">Próximas</p>
            </div>
            <div className="glass-card-premium p-3 rounded-2xl text-center">
              <Award className="size-5 text-success mx-auto mb-1" />
              <p className="text-xl font-black text-foreground">{competitions.filter(c => c.status === 'COMPLETED').length}</p>
              <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground">Finalizadas</p>
            </div>
          </div>
        )}
      </div>

      {/* Formulario de creación */}
      <AnimatePresence>
        {showForm && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="px-5 sm:px-8 lg:px-12 relative z-10 overflow-hidden"
          >
            <div className="glass-card-premium rounded-3xl p-5 space-y-4 holo-border">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black uppercase tracking-widest text-foreground">Nueva Competición</h3>
                <button onClick={() => setShowForm(false)} className="text-muted-foreground hover:text-foreground">
                  <X className="size-4" />
                </button>
              </div>

              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">Nombre</Label>
                <Input value={formName} onChange={e => setFormName(e.target.value)} placeholder="Ej: Vuelo Nacional 2025" className="bg-background/50" />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">Tipo</Label>
                  <select value={formType} onChange={e => setFormType(e.target.value)}
                    className="w-full h-10 rounded-xl bg-background/50 border border-border/50 px-3 text-sm font-bold">
                    {Object.entries(TYPE_CONFIG).map(([key, cfg]) => (
                      <option key={key} value={key}>{cfg.label}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">Fecha</Label>
                  <Input type="date" value={formDate} onChange={e => setFormDate(e.target.value)} className="bg-background/50" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">Lugar</Label>
                  <Input value={formLocation} onChange={e => setFormLocation(e.target.value)} placeholder="Ej: La Habana" className="bg-background/50" />
                </div>
                <div className="space-y-2">
                  <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">Distancia (km)</Label>
                  <Input type="number" value={formDistance} onChange={e => setFormDistance(e.target.value)} placeholder="Ej: 150" className="bg-background/50" />
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">Clima</Label>
                <Input value={formWeather} onChange={e => setFormWeather(e.target.value)} placeholder="Ej: Soleado, ventoso" className="bg-background/50" />
              </div>

              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">Notas</Label>
                <Textarea value={formNotes} onChange={e => setFormNotes(e.target.value)} placeholder="Observaciones..." className="bg-background/50" rows={2} />
              </div>

              <Button onClick={handleCreate} disabled={saving} className="w-full btn-neon text-white font-black uppercase tracking-widest text-xs h-12">
                {saving ? <Loader2 className="size-4 animate-spin" /> : 'Crear Competición'}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Listado de competiciones */}
      <div className="px-5 sm:px-8 lg:px-12 relative z-10 mt-4">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20">
            <Loader2 className="size-8 text-primary animate-spin" />
            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mt-4">Cargando...</p>
          </div>
        ) : competitions.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="size-20 rounded-3xl bg-amber-500/10 flex items-center justify-center mb-4">
              <Trophy className="size-10 text-amber-500/50" />
            </div>
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-2">Sin competiciones registradas</p>
            <p className="text-[10px] text-muted-foreground/60 mb-4">Crea tu primera competición para empezar a registrar resultados</p>
            <Button onClick={() => setShowForm(true)} className="btn-neon text-white font-black text-[10px] uppercase tracking-widest rounded-xl h-10 px-6">
              <Plus className="size-4 mr-1" /> Crear Primera Competición
            </Button>
          </div>
        ) : (
          <div className="responsive-grid">
            {competitions.map((comp, i) => {
              const typeCfg = TYPE_CONFIG[comp.type] || TYPE_CONFIG.FREESTYLE;
              const statusCfg = STATUS_CONFIG[comp.status] || STATUS_CONFIG.SCHEDULED;
              const TypeIcon = typeCfg.icon;

              return (
                <motion.div
                  key={comp.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.05, type: 'spring' as const, stiffness: 100, damping: 15 }}
                  whileTap={{ scale: 0.97 }}
                  whileHover={{ y: -4 }}
                  className="glass-card-premium group cursor-pointer overflow-hidden holo-border"
                >
                  <div className="p-4 relative z-10">
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="size-10 rounded-xl flex items-center justify-center shrink-0"
                          style={{ background: `${typeCfg.color} / 0.15)`, boxShadow: `0 0 12px -3px ${typeCfg.color} / 0.4)` }}
                        >
                          <TypeIcon className="size-5" style={{ color: typeCfg.color }} />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-black text-foreground truncate uppercase tracking-tight group-hover:text-primary transition-colors">
                            {comp.name}
                          </h3>
                          <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50">{typeCfg.label}</p>
                        </div>
                      </div>
                      <Badge className={`border-none text-[8px] font-black uppercase tracking-widest h-5 ${statusCfg.color}`}>
                        {statusCfg.label}
                      </Badge>
                    </div>

                    <div className="flex items-center gap-3 text-[10px] font-bold text-muted-foreground">
                      <div className="flex items-center gap-1">
                        <Calendar className="size-3" />
                        {formatDate(comp.date)}
                      </div>
                      {comp.location && (
                        <div className="flex items-center gap-1">
                          <MapPin className="size-3" />
                          {comp.location}
                        </div>
                      )}
                      {comp.distance && (
                        <div className="flex items-center gap-1">
                          <Target className="size-3" />
                          {comp.distance}km
                        </div>
                      )}
                    </div>

                    {comp.results.length > 0 && (
                      <div className="mt-3 pt-2 border-t border-border/20 flex items-center gap-2">
                        <Award className="size-3.5 text-amber-500" />
                        <span className="text-[10px] font-black text-foreground">{comp.results.length}</span>
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest">participantes</span>
                        {comp.results[0]?.pigeon && (
                          <Badge className="ml-auto bg-amber-500/10 text-amber-500 border-none text-[8px] font-black h-4 px-1.5">
                            1º: {comp.results[0].pigeon.name}
                          </Badge>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Línea inferior neón */}
                  <div className="absolute bottom-0 left-0 h-[2px] w-0 group-hover:w-full transition-all duration-500"
                    style={{ background: typeCfg.color, boxShadow: `0 0 8px ${typeCfg.color}` }}
                  />
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
