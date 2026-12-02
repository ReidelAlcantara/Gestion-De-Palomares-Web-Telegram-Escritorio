// ============================================
// ADMIN SCREEN v2 — Panel Super Admin "Ultra"
// PalomaGest — Centro de control del dueño
// --------------------------------------------
// Reescritura completa (petición del usuario): antes eran 7 KPIs
// planos y 2 botones. Ahora el panel expone TODAS las estadísticas
// y configuraciones disponibles del ecosistema:
//
//   pestaña RESUMEN  — KPIs héroe (usuarios, palomas, capturas,
//                      volumen económico) + malla completa por
//                      dominio + salud del sistema en vivo.
//   pestaña COMUNIDAD— tabla de usuarios con buscador (palomar,
//                      identidad, licencia, última sincronización)
//                      + actividad reciente global.
//   pestaña NEGOCIO  — licencias por tipo/estado, solicitudes
//                      pendientes, expiraciones próximas, mercado,
//                      puntos en circulación.
//   pestaña HERRAMIENTAS — broadcast global a toda la comunidad
//                      (todos/premium) + utilidades de sistema
//                      (purgar caché, forzar sync, comprobación de
//                      salud con latencia de BD y canal Telegram).
//
// Fuentes: /api/admin/stats (v2, extendida), /api/admin/users y
// /api/admin/broadcast — todas con guard isAdminUser.
// ============================================
'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  ShieldCheck, Users, Bird, RefreshCw, Activity, ArrowLeft, HeartPulse, CreditCard,
  Target, Database, TrendingUp, TrendingDown, Megaphone, Search, Loader2, Coins,
  Trophy, ShoppingCart, Store, BellRing, Eye, AlertTriangle, Wifi, WifiOff,
  Cpu, Timer, BadgeCheck, Send, ChevronRight, ChevronDown, Sparkles, Boxes,
} from 'lucide-react';
import { useAppStore } from '@/store/app-store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch } from '@/lib/api';
import { offlineQueue } from '@/lib/offline-queue';
import { toast } from 'sonner';
import { APP_VERSION } from '@/lib/version';

// ============================================
// Tipos: respuesta de /api/admin/stats (v2)
// ============================================
interface AdminStats {
  totalUsers: number;
  newUsers7d: number;
  newUsers30d: number;
  premiumUsers: number;
  telegramUsers: number;
  qvaPayUsers: number;
  emailAccounts: number;
  totalPigeons: number;
  activePigeons: number;
  inactivePigeons: number;
  malePigeons: number;
  femalePigeons: number;
  totalBreedings: number;
  breedingsInCourse: number;
  breedingsCompleted: number;
  breedingsFailed: number;
  chicksBorn: number;
  totalTreatments: number;
  activeTreatments: number;
  totalCaptures: number;
  capturesThisMonth: number;
  totalTransactions: number;
  purchases: number;
  sales: number;
  purchaseVolume: string;
  salesVolume: string;
  activeLicenses: number;
  expiredLicenses: number;
  pendingLicenseRequests: number;
  expiringLicenses: number;
  starsLicenses: number;
  qvapayLicenses: number;
  giftLicenses: number;
  manualLicenses: number;
  qvapayCharges: number;
  activeListings: number;
  soldListings: number;
  marketVolume: string;
  totalCompetitions: number;
  scheduledCompetitions: number;
  inProgressCompetitions: number;
  completedCompetitions: number;
  competitionResults: number;
  usersWithPoints: number;
  pointsInCirculation: number;
  pointsRedeemed: number;
  pendingNotifications: number;
  sentNotifications: number;
  failedNotifications: number;
  pendingTreatmentPlans: number;
  dbLatencyMs: number;
  dbOk: boolean;
  telegramConfigured: boolean;
}

interface AdminActivity {
  recentUsers: Array<{ username: string; loftName: string | null; identity: string; createdAt: string }>;
  recentPigeons: Array<{ name: string; owner: string; createdAt: string }>;
  recentBreedings: Array<{ state: string; owner: string; createdAt: string }>;
  recentTreatments: Array<{ disease: string; owner: string; createdAt: string }>;
  recentCaptures: Array<{ capturedName: string; owner: string; captureDate: string }>;
  recentSalesTx: Array<{ type: string; itemType: string; value: string; owner: string; createdAt: string }>;
}

// ============================================
// Tipos: respuesta de /api/admin/users
// ============================================
interface AdminUserRow {
  id: string;
  username: string;
  loftName: string | null;
  location: string | null;
  identity: string;
  telegramMasked: string | null;
  qvaPayUsername: string | null;
  createdAt: string;
  activePigeons: number;
  captures: number;
  breedings: number;
  treatments: number;
  license: { type: string; expiresAt: string; expired: boolean } | null;
  lastSyncAt: string | null;
}

type AdminTab = 'resumen' | 'comunidad' | 'negocio' | 'herramientas';

const ADMIN_TABS: Array<{ id: AdminTab; label: string; icon: React.ElementType }> = [
  { id: 'resumen', label: 'Resumen', icon: Activity },
  { id: 'comunidad', label: 'Comunidad', icon: Users },
  { id: 'negocio', label: 'Negocio', icon: Coins },
  { id: 'herramientas', label: 'Herramientas', icon: Cpu },
];

// ============================================
// Utilidades de formato
// ============================================
const fmt = (n: number | string | null | undefined): string => {
  const v = typeof n === 'string' ? parseFloat(n) : (n ?? 0);
  if (!isFinite(v)) return '0';
  // Compacto para miles: 12.4k, 1.2M
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 10_000) return `${(v / 1000).toFixed(1)}k`;
  return new Intl.NumberFormat('es').format(v);
};

const fmtMoney = (v: number | string | null | undefined): string => {
  const n = typeof v === 'string' ? parseFloat(v) : (v ?? 0);
  if (!isFinite(n)) return '$0';
  return `$${new Intl.NumberFormat('es', { maximumFractionDigits: 0 }).format(n)}`;
};

const timeAgo = (iso: string | null): string => {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 30) return `hace ${d} d`;
  return new Date(iso).toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' });
};

const BREEDING_STATE_LABEL: Record<string, string> = {
  CROSS_REGISTERED: 'Cruce registrado',
  EGGS_LAID: 'Huevos puestos',
  INCUBATING: 'Incubando',
  CHICKS_BORN: 'Pichones nacidos',
  COMPLETED: 'Completada',
  FAILED: 'Fallida',
};

// ============================================
// Subcomponente: tarjeta KPI reutilizable
// ============================================
function StatTile({
  label, value, sub, icon: Icon, color, bg, span,
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: React.ElementType;
  color: string;
  bg: string;
  span?: boolean;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={`glass-card p-4 rounded-3xl border border-white/5 flex flex-col justify-between ${span ? 'col-span-2' : ''} min-h-[6.5rem]`}
    >
      <div className="flex items-center gap-2">
        <div className={`size-8 rounded-lg ${bg} flex items-center justify-center ${color} flex-shrink-0`}>
          <Icon className="size-4" />
        </div>
        <span className="text-[10px] font-black uppercase tracking-tight opacity-70 leading-tight">{label}</span>
      </div>
      <div className="text-2xl font-black tracking-tighter leading-none">{value}</div>
      {sub && <p className="text-[9px] font-bold text-muted-foreground opacity-70 leading-tight">{sub}</p>}
    </motion.div>
  );
}

// ============================================
// Subcomponente: fila de barra proporcional
// (desglose tipo "3 de 10 activas")
// ============================================
function BarRow({ label, value, total, colorClass }: { label: string; value: number; total: number; colorClass: string }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold text-muted-foreground">{label}</span>
        <span className="text-[10px] font-black">{fmt(value)} <span className="opacity-40 font-bold">({pct}%)</span></span>
      </div>
      <div className="h-1.5 rounded-full bg-muted/20 overflow-hidden">
        <div className={`h-full rounded-full ${colorClass}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

// ============================================
// Componente Principal
// ============================================
export function AdminScreen() {
  const navigate = useAppStore(s => s.navigate);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [activity, setActivity] = useState<AdminActivity | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<AdminTab>('resumen');

  // Comunidad: usuarios + buscador
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userSearch, setUserSearch] = useState('');
  const [usersLoading, setUsersLoading] = useState(false);
  const searchDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Herramientas: broadcast + salud
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMsg, setBroadcastMsg] = useState('');
  const [broadcastSeg, setBroadcastSeg] = useState<'all' | 'premium'>('all');
  const [broadcasting, setBroadcasting] = useState(false);
  const [healthChecking, setHealthChecking] = useState(false);

  const fetchStats = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/stats');
      if (res.ok) {
        const data = await res.json();
        setStats(data.stats);
        setActivity(data.activity);
      } else {
        toast.error('Acceso denegado o error del servidor');
        navigate('configuracion');
      }
    } catch {
      toast.error('Error de red');
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  const fetchUsers = useCallback(async (search: string) => {
    setUsersLoading(true);
    try {
      const res = await apiFetch(`/api/admin/users?search=${encodeURIComponent(search)}`);
      if (res.ok) {
        const data = await res.json();
        setUsers(data.users || []);
        setUsersTotal(data.total || 0);
      }
    } catch {
      toast.error('Error al cargar usuarios');
    } finally {
      setUsersLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => { void fetchStats(); });
  }, [fetchStats]);

  // Cargar usuarios al llegar a la pestaña comunidad (lazy) y al
  // escribir en el buscador (debounce 400 ms)
  useEffect(() => {
    if (activeTab === 'comunidad' && users.length === 0 && !usersLoading) {
      queueMicrotask(() => { void fetchUsers(''); });
    }
  }, [activeTab]);

  const handleUserSearch = (value: string) => {
    setUserSearch(value);
    if (searchDebounce.current) clearTimeout(searchDebounce.current);
    searchDebounce.current = setTimeout(() => {
      void fetchUsers(value.trim());
    }, 400);
  };

  // ============================================
  // Utilidades reales del sistema
  // ============================================
  const handlePurgeCache = async () => {
    try {
      let deleted = 0;
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(async (k) => {
          const ok = await caches.delete(k);
          if (ok) deleted++;
        }));
      }
      await fetchStats();
      toast.success(`Caché purgada (${deleted} almacenes eliminados). Datos recargados.`);
    } catch {
      toast.error('No se pudo purgar la caché');
    }
  };

  const handleForceSync = async () => {
    try {
      // 1) Vaciar la cola offline local (como antes)
      const result = await offlineQueue.processQueue();

      // v4.3.3 (P1-20/P3-05 del informe): el botón AHORA llama de
      // verdad al procesador del servidor — antes solo procesaba la
      // cola offline local y NUNCA disparaba el envío de notificaciones
      // (el endpoint quedaba exclusivamente para el cron).
      const processRes = await apiFetch('/api/notifications/process-pending');
      const procData = processRes.ok ? await processRes.json().catch(() => null) : null;
      const pr = procData?.results ?? null;

      // v4.3.3 (P2-19): contador real desde el servidor (antes contaba
      // status !== 'SENT' sobre 20 filas y lo llamaba "activas")
      const unreadRes = await apiFetch('/api/notifications/unread-count');
      const unread = unreadRes.ok ? ((await unreadRes.json())?.count ?? 0) : 0;

      const notifPart = pr
        ? `Notificaciones: ${pr.sent ?? 0} enviadas${pr.failed ? `, ${pr.failed} fallidas` : ''}${pr.stoppedEarly ? ' (lote parcial)' : ''}. `
        : '';
      toast.success(`Sync completado: ${result.success} operaciones sincronizadas (${result.failed} pendientes). ${notifPart}Quedan ${unread} pendientes de entrega.`);
    } catch {
      toast.error('No se pudo forzar la sincronización');
    }
  };

  // Broadcast global → POST /api/admin/broadcast
  const handleBroadcast = async () => {
    if (broadcasting) return;
    if (!broadcastTitle.trim()) {
      toast.error('Ponle un título al anuncio');
      return;
    }
    if (broadcastMsg.trim().length < 10) {
      toast.error('El mensaje debe tener al menos 10 caracteres');
      return;
    }
    setBroadcasting(true);
    try {
      const res = await apiFetch('/api/admin/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: broadcastTitle.trim(), message: broadcastMsg.trim(), segment: broadcastSeg }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success('Anuncio enviado', { description: data.message || '' });
        setBroadcastOpen(false);
        setBroadcastTitle('');
        setBroadcastMsg('');
        setBroadcastSeg('all');
        // Refrescar las notificaciones pendientes del resumen
        void fetchStats();
      } else {
        toast.error(data.error || 'No se pudo enviar el anuncio');
      }
    } catch {
      toast.error('Error de conexión al enviar el anuncio');
    } finally {
      setBroadcasting(false);
    }
  };

  // Comprobación de salud manual → /api/health (público) + latencia
  const handleHealthCheck = async () => {
    if (healthChecking) return;
    setHealthChecking(true);
    try {
      const res = await apiFetch('/api/health');
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.status === 'ok') {
        toast.success('Sistema sano', {
          description: `BD en línea (${data.latencyMs ?? '?'} ms) · v${data.version ?? APP_VERSION}`,
        });
      } else {
        toast.error('Sistema degradado', { description: 'La base de datos no responde — revisa Neon.' });
      }
      void fetchStats();
    } catch {
      toast.error('No se pudo contactar el healthcheck');
    } finally {
      setHealthChecking(false);
    }
  };

  // ============================================
  // Datos derivados para el resumen
  // ============================================
  const netVolume = stats
    ? (parseFloat(stats.salesVolume) || 0) - (parseFloat(stats.purchaseVolume) || 0)
    : 0;

  const heroCards = stats ? [
    { label: 'Usuarios', value: fmt(stats.totalUsers), sub: `+${fmt(stats.newUsers30d)} en 30 días`, icon: Users, color: 'text-blue-500', bg: 'bg-blue-500/10' },
    { label: 'Palomas', value: fmt(stats.totalPigeons), sub: `${fmt(stats.activePigeons)} activas · ${fmt(stats.inactivePigeons)} de baja`, icon: Bird, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
    { label: 'Capturas', value: fmt(stats.totalCaptures), sub: `${fmt(stats.capturesThisMonth)} este mes`, icon: Target, color: 'text-purple-500', bg: 'bg-purple-500/10' },
    { label: 'Premium', value: fmt(stats.premiumUsers), sub: `${fmt(stats.activeLicenses)} licencias activas`, icon: ShieldCheck, color: 'text-amber-500', bg: 'bg-amber-500/10' },
    { label: 'Volumen ventas', value: fmtMoney(stats.salesVolume), sub: `${fmt(stats.sales)} ventas registradas`, icon: TrendingUp, color: 'text-teal-500', bg: 'bg-teal-500/10' },
    { label: 'Volumen compras', value: fmtMoney(stats.purchaseVolume), sub: `${fmt(stats.purchases)} compras registradas`, icon: TrendingDown, color: 'text-rose-500', bg: 'bg-rose-500/10' },
  ] : [];

  return (
    <div className="min-h-screen relative pb-32">
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />

      {/* Header Admin */}
      <div className="relative px-5 sm:px-8 pt-8 pb-6 overflow-hidden">
        <div className="absolute top-0 right-0 size-64 bg-destructive/5 rounded-full blur-3xl -mr-32 -mt-32" />
        <div className="relative z-10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => navigate('configuracion')} className="size-10 rounded-xl bg-background/50 backdrop-blur-md border border-white/5">
              <ArrowLeft className="size-5" />
            </Button>
            <div className="size-12 rounded-2xl bg-destructive flex items-center justify-center shadow-lg shadow-destructive/20">
              <ShieldCheck className="size-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-black tracking-tighter uppercase text-destructive">Super Admin</h1>
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-50">
                v{APP_VERSION} · {stats ? `${fmt(stats.totalUsers)} usuarios` : 'cargando…'}
              </p>
            </div>
          </div>
          <Button variant="outline" size="icon" onClick={fetchStats} disabled={loading} className="rounded-xl">
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* Tabs del panel (pill-nav, mismo patrón que Configuración) */}
      <div className="px-5 sm:px-8 mb-6">
        <div className="glass-card rounded-2xl p-1 gap-1 overflow-x-auto no-scrollbar flex">
          {ADMIN_TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 flex items-center justify-center gap-2 h-10 px-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${
                activeTab === tab.id ? 'bg-destructive text-white shadow-lg shadow-destructive/20' : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
              }`}
            >
              <tab.icon className="size-4" />
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Contenido */}
      <div className="px-5 sm:px-8 space-y-4">
        <div className="max-w-4xl">

          {/* ==========================================
              PESTAÑA RESUMEN — la vista "todo de un vistazo"
              ========================================== */}
          {activeTab === 'resumen' && (
            <motion.div key="resumen" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">

              {/* KPIs héroe: 6 tarjetas grandes */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {heroCards.map(card => (
                  <StatTile key={card.label} label={card.label} value={loading ? '…' : card.value} sub={card.sub} icon={card.icon} color={card.color} bg={card.bg} />
                ))}
              </div>

              {/* Malla completa por dominio: reproducción, salud,
                  economía, gamificación — TODO lo que hay en BD */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <StatTile label="Reproducciones" value={loading ? '…' : fmt(stats?.totalBreedings ?? 0)} sub={`${fmt(stats?.breedingsInCourse ?? 0)} en curso · ${fmt(stats?.chicksBorn ?? 0)} pichones`} icon={HeartPulse} color="text-pink-500" bg="bg-pink-500/10" />
                <StatTile label="Completadas" value={loading ? '…' : fmt(stats?.breedingsCompleted ?? 0)} sub={`${fmt(stats?.breedingsFailed ?? 0)} fallidas`} icon={BadgeCheck} color="text-violet-500" bg="bg-violet-500/10" />
                <StatTile label="Tratamientos" value={loading ? '…' : fmt(stats?.totalTreatments ?? 0)} sub={`${fmt(stats?.activeTreatments ?? 0)} vigentes hoy`} icon={Activity} color="text-rose-500" bg="bg-rose-500/10" />
                <StatTile label="Transacciones" value={loading ? '…' : fmt(stats?.totalTransactions ?? 0)} sub={`${fmt(stats?.purchases ?? 0)} compras · ${fmt(stats?.sales ?? 0)} ventas`} icon={CreditCard} color="text-cyan-500" bg="bg-cyan-500/10" />
                <StatTile label="Balance neto" value={loading ? '…' : fmtMoney(netVolume)} sub="ventas − compras del ecosistema" icon={Coins} color={netVolume >= 0 ? 'text-emerald-500' : 'text-rose-500'} bg={netVolume >= 0 ? 'bg-emerald-500/10' : 'bg-rose-500/10'} />
                <StatTile label="Competiciones" value={loading ? '…' : fmt(stats?.totalCompetitions ?? 0)} sub={`${fmt(stats?.inProgressCompetitions ?? 0)} en juego · ${fmt(stats?.competitionResults ?? 0)} resultados`} icon={Trophy} color="text-indigo-500" bg="bg-indigo-500/10" />
              </div>

              {/* Desglose de la bandada con barras */}
              <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                <h3 className="text-[10px] font-black uppercase tracking-[0.2em] opacity-30 ml-1">Desglose de la Bandada</h3>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="space-y-3">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-60">Por estado</p>
                    <BarRow label="Activas" value={stats?.activePigeons ?? 0} total={stats?.totalPigeons ?? 0} colorClass="bg-emerald-500" />
                    <BarRow label="De baja" value={stats?.inactivePigeons ?? 0} total={stats?.totalPigeons ?? 0} colorClass="bg-rose-500" />
                  </div>
                  <div className="space-y-3">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-60">Por sexo</p>
                    <BarRow label="Machos" value={stats?.malePigeons ?? 0} total={stats?.totalPigeons ?? 0} colorClass="bg-blue-500" />
                    <BarRow label="Hembras" value={stats?.femalePigeons ?? 0} total={stats?.totalPigeons ?? 0} colorClass="bg-pink-500" />
                  </div>
                </div>
              </div>

              {/* Salud del sistema en vivo */}
              <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-[10px] font-black uppercase tracking-[0.2em] opacity-30 ml-1 flex items-center gap-2">
                    <Cpu className="size-3.5" /> Salud del Sistema
                  </h3>
                  <Badge className={`border-none text-[8px] font-black tracking-widest uppercase ${stats?.dbOk ? 'bg-emerald-500/10 text-emerald-400' : 'bg-destructive/10 text-destructive'}`}>
                    {stats?.dbOk ? 'Operativo' : 'Caído'}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-2xl bg-muted/10 space-y-1">
                    <div className="flex items-center gap-2 text-[10px] font-bold text-muted-foreground">
                      <Timer className="size-3.5" /> Latencia BD
                    </div>
                    <p className="text-lg font-black tracking-tighter">{stats ? `${stats.dbLatencyMs} ms` : '…'}</p>
                  </div>
                  <div className="p-3 rounded-2xl bg-muted/10 space-y-1">
                    <div className="flex items-center gap-2 text-[10px] font-bold text-muted-foreground">
                      {stats?.telegramConfigured ? <Wifi className="size-3.5 text-emerald-500" /> : <WifiOff className="size-3.5 text-amber-500" />} Bot Telegram
                    </div>
                    <p className="text-lg font-black tracking-tighter">{stats ? (stats.telegramConfigured ? 'Activo' : 'Sin config') : '…'}</p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3 rounded-2xl bg-muted/10 space-y-1">
                    <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest">Notif. pendientes</p>
                    <p className="text-base font-black">{fmt(stats?.pendingNotifications ?? 0)}</p>
                  </div>
                  <div className="p-3 rounded-2xl bg-muted/10 space-y-1">
                    <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest">Notif. enviadas</p>
                    <p className="text-base font-black">{fmt(stats?.sentNotifications ?? 0)}</p>
                  </div>
                  <div className="p-3 rounded-2xl bg-muted/10 space-y-1">
                    <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest">Notif. fallidas</p>
                    <p className={`text-base font-black ${(stats?.failedNotifications ?? 0) > 0 ? 'text-destructive' : ''}`}>{fmt(stats?.failedNotifications ?? 0)}</p>
                  </div>
                </div>
              </div>

              {/* Actividad reciente global */}
              <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                <h3 className="text-[10px] font-black uppercase tracking-[0.2em] opacity-30 ml-1 flex items-center gap-2">
                  <Activity className="size-3.5" /> Actividad Reciente
                </h3>
                {loading && <p className="text-[10px] font-bold text-muted-foreground">Cargando…</p>}
                {activity && (
                  <div className="space-y-1.5">
                    {[
                      ...activity.recentUsers.map(u => ({ key: `u-${u.username}`, icon: Users, text: `${u.username} (${u.identity}) se unió`, time: u.createdAt, color: 'text-blue-500' })),
                      ...activity.recentPigeons.map(p => ({ key: `p-${p.name}-${p.createdAt}`, icon: Bird, text: `${p.owner} registró a ${p.name}`, time: p.createdAt, color: 'text-emerald-500' })),
                      ...activity.recentCaptures.map(c => ({ key: `c-${c.capturedName}-${c.captureDate}`, icon: Target, text: `${c.owner} capturó a ${c.capturedName}`, time: c.captureDate, color: 'text-purple-500' })),
                      ...activity.recentBreedings.map(b => ({ key: `b-${b.owner}-${b.createdAt}`, icon: HeartPulse, text: `${b.owner}: cría ${BREEDING_STATE_LABEL[b.state] || b.state}`, time: b.createdAt, color: 'text-pink-500' })),
                      ...activity.recentTreatments.map(t => ({ key: `t-${t.owner}-${t.createdAt}`, icon: Activity, text: `${t.owner} inició tratamiento (${t.disease})`, time: t.createdAt, color: 'text-rose-500' })),
                    ]
                      .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
                      .slice(0, 10)
                      .map(ev => (
                        <div key={ev.key} className="flex items-center gap-3 p-2.5 rounded-xl bg-muted/5">
                          <ev.icon className={`size-4 ${ev.color} flex-shrink-0`} />
                          <span className="text-[11px] font-bold flex-1 min-w-0 truncate">{ev.text}</span>
                          <span className="text-[9px] font-black uppercase opacity-40 whitespace-nowrap">{timeAgo(ev.time)}</span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {/* ==========================================
              PESTAÑA COMUNIDAD — usuarios + buscador
              ========================================== */}
          {activeTab === 'comunidad' && (
            <motion.div key="comunidad" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
              {/* Identidad de la comunidad */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatTile label="Usuarios" value={fmt(stats?.totalUsers ?? 0)} sub={`+${fmt(stats?.newUsers7d ?? 0)} esta semana`} icon={Users} color="text-blue-500" bg="bg-blue-500/10" />
                <StatTile label="Cuentas Telegram" value={fmt(stats?.telegramUsers ?? 0)} sub={`+${fmt(stats?.newUsers30d ?? 0)} en 30 días`} icon={Send} color="text-sky-500" bg="bg-sky-500/10" />
                <StatTile label="Cuentas QvaPay" value={fmt(stats?.qvaPayUsers ?? 0)} sub="mini-app de pago" icon={Coins} color="text-amber-500" bg="bg-amber-500/10" />
                <StatTile label="Con email" value={fmt(stats?.emailAccounts ?? 0)} sub="login sin Telegram" icon={BadgeCheck} color="text-violet-500" bg="bg-violet-500/10" />
              </div>

              {/* Buscador */}
              <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-[10px] font-black uppercase tracking-[0.2em] opacity-30 flex-1">Directorio de Usuarios</h3>
                  <Badge className="bg-primary/10 text-primary border-none text-[8px] font-black tracking-widest uppercase">{fmt(usersTotal)}</Badge>
                </div>
                <div className="relative">
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground opacity-50" />
                  <Input
                    className="h-12 sm:h-11 pl-12 rounded-xl bg-background/50 border-none shadow-sm font-bold"
                    placeholder="Buscar por usuario o palomar…"
                    value={userSearch}
                    onChange={e => handleUserSearch(e.target.value)}
                  />
                </div>

                {/* Lista de usuarios (tarjetas compactas, responsive) */}
                {usersLoading && (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="size-6 animate-spin text-primary" />
                  </div>
                )}
                {!usersLoading && users.length === 0 && (
                  <p className="text-[10px] font-bold text-muted-foreground/50 py-4 text-center">Sin resultados para «{userSearch}».</p>
                )}
                <div className="space-y-2">
                  {users.map(u => (
                    <div key={u.id} className="p-3 rounded-2xl bg-muted/5 border border-white/5 space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-black flex-1 min-w-0 truncate">{u.loftName || u.username}</span>
                        <Badge className={`border-none text-[8px] font-black uppercase tracking-widest ${
                          u.identity === 'Telegram' ? 'bg-sky-500/10 text-sky-500' : u.identity === 'QvaPay' ? 'bg-amber-500/10 text-amber-500' : 'bg-muted/20 text-muted-foreground'
                        }`}>{u.identity}</Badge>
                        {u.license && (
                          <Badge className={`border-none text-[8px] font-black uppercase tracking-widest ${u.license.expired ? 'bg-destructive/10 text-destructive' : 'bg-emerald-500/10 text-emerald-500'}`}>
                            {u.license.type} {u.license.expired ? '· expirada' : '· activa'}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-[9px] font-bold text-muted-foreground flex-wrap">
                        <span className="inline-flex items-center gap-1"><Bird className="size-3" /> {fmt(u.activePigeons)}</span>
                        <span className="inline-flex items-center gap-1"><Target className="size-3" /> {fmt(u.captures)}</span>
                        <span className="inline-flex items-center gap-1"><HeartPulse className="size-3" /> {fmt(u.breedings)}</span>
                        <span className="inline-flex items-center gap-1"><Activity className="size-3" /> {fmt(u.treatments)}</span>
                        <span className="ml-auto opacity-60">Sync: {timeAgo(u.lastSyncAt)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          )}

          {/* ==========================================
              PESTAÑA NEGOCIO — licencias, mercado, puntos
              ========================================== */}
          {activeTab === 'negocio' && (
            <motion.div key="negocio" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">

              {/* Solicitudes pendientes + expiraciones: lo que el
                  dueño necesita atender HOY */}
              <div className="grid grid-cols-2 gap-3">
                <StatTile label="Solicitudes pendientes" value={fmt(stats?.pendingLicenseRequests ?? 0)} sub="esperan tu aprobación" icon={AlertTriangle} color="text-amber-500" bg="bg-amber-500/10" span />
                <StatTile label="Expiran en 30 días" value={fmt(stats?.expiringLicenses ?? 0)} sub="renovaciones próximas" icon={Timer} color="text-orange-500" bg="bg-orange-500/10" />
                <StatTile label="Cargos QvaPay/Stars" value={fmt(stats?.qvapayCharges ?? 0)} sub="cobros idempotentes" icon={CreditCard} color="text-cyan-500" bg="bg-cyan-500/10" />
              </div>

              {/* Licencias por tipo y estado */}
              <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                <h3 className="text-[10px] font-black uppercase tracking-[0.2em] opacity-30 ml-1">Licencias</h3>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="space-y-3">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-60">Por estado</p>
                    <BarRow label="Activas" value={stats?.activeLicenses ?? 0} total={(stats?.activeLicenses ?? 0) + (stats?.expiredLicenses ?? 0)} colorClass="bg-emerald-500" />
                    <BarRow label="Expiradas/desactivadas" value={stats?.expiredLicenses ?? 0} total={(stats?.activeLicenses ?? 0) + (stats?.expiredLicenses ?? 0)} colorClass="bg-rose-500" />
                  </div>
                  <div className="space-y-3">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-60">Por tipo</p>
                    <BarRow label="Stars" value={stats?.starsLicenses ?? 0} total={stats?.totalUsers ? Math.max(stats.starsLicenses + stats.qvapayLicenses + stats.giftLicenses + stats.manualLicenses, 1) : 1} colorClass="bg-amber-500" />
                    <BarRow label="QvaPay" value={stats?.qvapayLicenses ?? 0} total={Math.max((stats?.starsLicenses ?? 0) + (stats?.qvapayLicenses ?? 0) + (stats?.giftLicenses ?? 0) + (stats?.manualLicenses ?? 0), 1)} colorClass="bg-cyan-500" />
                    <BarRow label="Regaladas" value={stats?.giftLicenses ?? 0} total={Math.max((stats?.starsLicenses ?? 0) + (stats?.qvapayLicenses ?? 0) + (stats?.giftLicenses ?? 0) + (stats?.manualLicenses ?? 0), 1)} colorClass="bg-violet-500" />
                    <BarRow label="Manuales" value={stats?.manualLicenses ?? 0} total={Math.max((stats?.starsLicenses ?? 0) + (stats?.qvapayLicenses ?? 0) + (stats?.giftLicenses ?? 0) + (stats?.manualLicenses ?? 0), 1)} colorClass="bg-blue-500" />
                  </div>
                </div>
              </div>

              {/* Mercado común */}
              <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                <h3 className="text-[10px] font-black uppercase tracking-[0.2em] opacity-30 ml-1 flex items-center gap-2">
                  <Store className="size-3.5" /> Mercado Común
                </h3>
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3 rounded-2xl bg-muted/10 space-y-1">
                    <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest">Publicaciones activas</p>
                    <p className="text-lg font-black">{fmt(stats?.activeListings ?? 0)}</p>
                  </div>
                  <div className="p-3 rounded-2xl bg-muted/10 space-y-1">
                    <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest">Vendidas</p>
                    <p className="text-lg font-black">{fmt(stats?.soldListings ?? 0)}</p>
                  </div>
                  <div className="p-3 rounded-2xl bg-muted/10 space-y-1">
                    <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest">Volumen (GMV)</p>
                    <p className="text-lg font-black">{fmtMoney(stats?.marketVolume ?? 0)}</p>
                  </div>
                </div>
              </div>

              {/* Puntos y gamificación */}
              <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                <h3 className="text-[10px] font-black uppercase tracking-[0.2em] opacity-30 ml-1 flex items-center gap-2">
                  <Trophy className="size-3.5" /> Puntos y Gamificación
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <StatTile label="Usuarios con puntos" value={fmt(stats?.usersWithPoints ?? 0)} icon={Users} color="text-indigo-500" bg="bg-indigo-500/10" />
                  <StatTile label="Puntos en circulación" value={fmt(stats?.pointsInCirculation ?? 0)} icon={Coins} color="text-amber-500" bg="bg-amber-500/10" />
                  <StatTile label="Puntos canjeados" value={fmt(stats?.pointsRedeemed ?? 0)} sub="por licencia (500 = 1 año)" icon={BadgeCheck} color="text-emerald-500" bg="bg-emerald-500/10" />
                  <StatTile label="Resultados subidos" value={fmt(stats?.competitionResults ?? 0)} sub={`${fmt(stats?.completedCompetitions ?? 0)} competiciones completadas`} icon={Trophy} color="text-purple-500" bg="bg-purple-500/10" />
                </div>
              </div>
            </motion.div>
          )}

          {/* ==========================================
              PESTAÑA HERRAMIENTAS — acciones del dueño
              ========================================== */}
          {activeTab === 'herramientas' && (
            <motion.div key="herramientas" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">

              {/* Broadcast global */}
              <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                <div className="flex items-center gap-3">
                  <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                    <Megaphone className="size-5" />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">Anuncio Global</h3>
                    <p className="text-[9px] font-bold text-muted-foreground opacity-70">Comunicación oficial a toda la comunidad</p>
                  </div>
                </div>
                <p className="text-[10px] font-bold text-muted-foreground/70 leading-relaxed">
                  Encola una notificación para todos tus usuarios (o solo los premium): novedades de versión,
                  avisos de mantenimiento, competición destacada. Llega a la campana de cada palomar y, con
                  Telegram vinculado, también a su chat — máximo 3 envíos por hora.
                </p>
                <Button
                  onClick={() => setBroadcastOpen(true)}
                  className="w-full btn-auto h-11 rounded-xl bg-primary text-white font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20"
                >
                  <Megaphone className="size-4 mr-2" /> Redactar anuncio
                </Button>
              </div>

              {/* Utilidades de sistema */}
              <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                <div className="flex items-center gap-3">
                  <div className="size-10 rounded-xl bg-muted/10 text-muted-foreground flex items-center justify-center">
                    <Boxes className="size-5" />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">Utilidades del Sistema</h3>
                    <p className="text-[9px] font-bold text-muted-foreground opacity-70">Mantenimiento directo del despliegue</p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <Button variant="outline" className="flex-1 h-11 rounded-xl text-[10px] font-black uppercase tracking-widest" onClick={handlePurgeCache}>
                    <Database className="size-4 mr-2 text-primary" /> Purgar caché
                  </Button>
                  <Button variant="outline" className="flex-1 h-11 rounded-xl text-[10px] font-black uppercase tracking-widest" onClick={handleForceSync}>
                    <RefreshCw className="size-4 mr-2 text-primary" /> Forzar sync
                  </Button>
                </div>
                <Button
                  variant="outline"
                  className="w-full h-11 rounded-xl text-[10px] font-black uppercase tracking-widest"
                  onClick={handleHealthCheck}
                  disabled={healthChecking}
                >
                  {healthChecking
                    ? <Loader2 className="size-4 mr-2 animate-spin" />
                    : <Eye className="size-4 mr-2 text-emerald-500" />}
                  {healthChecking ? 'Comprobando…' : 'Comprobar salud del sistema'}
                </Button>
              </div>

              {/* Recordatorios de attention del dueño */}
              <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                <h3 className="text-[10px] font-black uppercase tracking-[0.2em] opacity-30 ml-1 flex items-center gap-2">
                  <BellRing className="size-3.5" /> Pendientes que te tocan
                </h3>
                <div className="space-y-2">
                  <div className="flex items-center justify-between p-3 rounded-2xl bg-muted/5">
                    <span className="text-[10px] font-bold">Solicitudes de licencia por aprobar</span>
                    <Badge className={`border-none text-[9px] font-black ${(stats?.pendingLicenseRequests ?? 0) > 0 ? 'bg-amber-500/10 text-amber-500' : 'bg-emerald-500/10 text-emerald-500'}`}>
                      {fmt(stats?.pendingLicenseRequests ?? 0)}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-2xl bg-muted/5">
                    <span className="text-[10px] font-bold">Notificaciones falladas por revisar</span>
                    <Badge className={`border-none text-[9px] font-black ${(stats?.failedNotifications ?? 0) > 0 ? 'bg-destructive/10 text-destructive' : 'bg-emerald-500/10 text-emerald-500'}`}>
                      {fmt(stats?.failedNotifications ?? 0)}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-2xl bg-muted/5">
                    <span className="text-[10px] font-bold">Planes de tratamiento por enviar (cron)</span>
                    <Badge className="border-none text-[9px] font-black bg-muted/20 text-muted-foreground">
                      {fmt(stats?.pendingTreatmentPlans ?? 0)}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-2xl bg-muted/5">
                    <span className="text-[10px] font-bold">Competiciones programadas por organizar</span>
                    <Badge className="border-none text-[9px] font-black bg-muted/20 text-muted-foreground">
                      {fmt(stats?.scheduledCompetitions ?? 0)}
                    </Badge>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </div>

      {/* Diálogo Broadcast — redacción del anuncio global */}
      {broadcastOpen && (
        <div className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4 sm:p-6 backdrop-blur-md" onClick={() => (broadcasting ? null : setBroadcastOpen(false))}>
          {/* v4.24.0 (bug del dueño, versión web): el Textarea base crece
              con el contenido (field-sizing-content), así que un anuncio
              largo empujaba los botones fuera de la pantalla. Ahora el
              diálogo tiene tope de alto, la zona del formulario es la que
              hace scroll y los botones viven en un pie SIEMPRE visible. */}
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="w-full max-w-md max-h-[85vh] flex flex-col overflow-hidden glass-card rounded-[2.5rem] border-white/10"
            onClick={e => e.stopPropagation()}
          >
            {/* Cabecera fija */}
            <div className="flex items-center gap-3 p-6 pb-4 sm:pt-8 shrink-0">
              <div className="size-11 rounded-2xl bg-primary flex items-center justify-center shadow-lg shadow-primary/20">
                <Megaphone className="size-5 text-white" />
              </div>
              <div>
                <h3 className="text-lg font-black uppercase tracking-tight">Anuncio global</h3>
                <p className="text-[10px] font-bold text-muted-foreground">Llega a la campana (y Telegram) de cada usuario</p>
              </div>
            </div>

            {/* Formulario: esta zona hace scroll, no el diálogo entero */}
            <div className="flex-1 min-h-0 overflow-y-auto px-6 sm:px-8 space-y-5 pb-2">
              {/* Segmento */}
              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Destinatarios</Label>
                <div className="flex gap-2">
                  <button
                    onClick={() => setBroadcastSeg('all')}
                    className={`flex-1 h-10 rounded-xl text-[9px] font-black uppercase tracking-widest border transition-all ${
                      broadcastSeg === 'all' ? 'border-primary/50 bg-primary/10 text-primary' : 'border-white/5 bg-muted/10 text-muted-foreground'
                    }`}
                  >
                    Todos ({fmt(stats?.totalUsers ?? 0)})
                  </button>
                  <button
                    onClick={() => setBroadcastSeg('premium')}
                    className={`flex-1 h-10 rounded-xl text-[9px] font-black uppercase tracking-widest border transition-all ${
                      broadcastSeg === 'premium' ? 'border-amber-500/50 bg-amber-500/10 text-amber-500' : 'border-white/5 bg-muted/10 text-muted-foreground'
                    }`}
                  >
                    Premium ({fmt(stats?.premiumUsers ?? 0)})
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Título</Label>
                <Input
                  className="h-11 rounded-xl bg-background/50 border-none shadow-sm font-bold"
                  placeholder="Novedades de la versión…"
                  value={broadcastTitle}
                  onChange={e => setBroadcastTitle(e.target.value)}
                  maxLength={120}
                  disabled={broadcasting}
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Mensaje</Label>
                  <span className={`text-[9px] font-black ${broadcastMsg.length > 1000 ? 'text-destructive' : 'text-muted-foreground/50'}`}>
                    {broadcastMsg.length}/1000
                  </span>
                </div>
                <Textarea
                  // tope propio: crece con el texto (field-sizing-content)
                  // hasta 12rem y después hace scroll INTERNO — nunca empuja
                  // el resto del diálogo fuera de la pantalla
                  className="min-h-28 max-h-48 rounded-xl bg-background/50 border-none shadow-sm text-xs font-bold resize-none"
                  placeholder="Cuéntale a tu comunidad lo que necesita saber…"
                  value={broadcastMsg}
                  maxLength={1000}
                  onChange={e => setBroadcastMsg(e.target.value)}
                  disabled={broadcasting}
                />
              </div>
            </div>

            {/* Pie fijo: enviar/cancelar SIEMPRE a la vista */}
            <div className="flex gap-3 p-6 pt-4 sm:pb-8 shrink-0">
              <Button variant="outline" className="flex-1 h-11 rounded-xl font-black uppercase text-[10px]" onClick={() => setBroadcastOpen(false)} disabled={broadcasting}>
                Cancelar
              </Button>
              <Button
                className="flex-1 h-11 rounded-xl font-black uppercase text-[10px] shadow-xl shadow-primary/20"
                disabled={broadcasting || !broadcastTitle.trim() || broadcastMsg.trim().length < 10}
                onClick={handleBroadcast}
              >
                {broadcasting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4 mr-2" />}
                {broadcasting ? 'Enviando…' : 'Enviar ahora'}
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
