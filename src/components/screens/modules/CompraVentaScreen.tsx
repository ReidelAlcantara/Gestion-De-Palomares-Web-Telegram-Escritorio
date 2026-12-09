// ============================================
// COMPRA VENTA SCREEN - Módulo 6 - PalomaGest
// Pantalla principal con diseño "Statify Experience".
// Registro y gestión financiera con estilo premium.
// ============================================
'use client';

import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  DollarSign,
  Plus,
  TrendingUp,
  TrendingDown,
  Search,
  ShoppingCart,
  ShoppingBag,
  LayoutList,
  Activity,
  ArrowUpRight,
  ArrowDownLeft,
  Store,
  Bird,
  Package,
  MapPin,
  Eye,
  X,
  Loader2,
  Camera,
  ChevronDown,
  Users,
  Sparkles,
  Star,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useAppStore } from '@/store/app-store';
import { TransactionCard } from '@/components/transaction/TransactionCard';
import { apiFetch } from '@/lib/api';
import { prepareImageForUpload } from '@/lib/image-resize';
import { fetchAllPages } from '@/lib/list-pages';
import { toast } from 'sonner';
import { haptic } from '@/lib/haptics';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { getCachedRows, cacheRows } from '@/lib/sync/engine';
import { toTransactionData, transactionsSummary, pigeonsByIdMap, type TransactionMirrorData } from '@/lib/sync/adapters';
import { readGlobalCache, writeGlobalCache } from '@/lib/sync/global-cache';
import { optimizedImageUrl } from '@/lib/image-url';
import { StaleDataBanner } from '@/components/shared/StaleDataBanner';
import { SafeImage } from '@/components/ui/SafeImage';
// V5 Fase F (P6): pestaña Comunidad del módulo — subastas, «se busca»
// y perfil público con insignias (secciones con su propio estado).
import { SubastasSection } from '@/components/community/SubastasSection';
import { SeBuscaSection } from '@/components/community/SeBuscaSection';
import { PerfilPublicoSection } from '@/components/community/PerfilPublicoSection';

// ============================================
// Tipos
// ============================================
interface FinancialSummary {
  totalIncome: number;
  totalExpenses: number;
  netBalance: number;
}

// ============================================
// Variantes de Animación
// ============================================
const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.05, delayChildren: 0.1 },
  },
};

// ============================================
// Pantalla principal CompraVentaScreen
// ============================================
// Sprint 2 (auditoría 2026-11-14): el mercado común pagina de a 60
// publicaciones con "Cargar más" — antes el GET descargaba el feed
// completo de todos los usuarios en cada visita a la pestaña.
const MARKET_PAGE_SIZE = 60;

export function CompraVentaScreen() {
  const navigate = useAppStore((s) => s.navigate);

  const [loading, setLoading] = useState(true);
  const [transactions, setTransactions] = useState<TransactionMirrorData[]>([]);
  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [mainTab, setMainTab] = useState('transactions');

  // Estado del mercado común
  const [marketListings, setMarketListings] = useState<any[]>([]);
  const [marketLoading, setMarketLoading] = useState(false);
  // Sprint 2: paginación — hay más publicaciones tras la página actual
  const [marketHasMore, setMarketHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // Fase C4 (v4.1.0): edad de la caché global del mercado (null = fresco)
  const [marketCacheAge, setMarketCacheAge] = useState<number | null>(null);
  const [showMarketForm, setShowMarketForm] = useState(false);
  const [marketForm, setMarketForm] = useState({ type: 'PIGEON', title: '', description: '', price: '', currency: 'USD', contactInfo: '', imageUrl: '', pigeonId: '' });
  const [uploadingImage, setUploadingImage] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [userPigeons, setUserPigeons] = useState<any[]>([]);
  // V5 Fase F (P6-4): tira de anuncios destacados vigentes (máx 6).
  const [featuredListings, setFeaturedListings] = useState<any[]>([]);

  // Subir imagen del mercado
  const handleMarketImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPreviewImage(URL.createObjectURL(file));
    setUploadingImage(true);
    try {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const res = await apiFetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: reader.result, filename: `market-${Date.now()}` }),
        });
        if (res.ok) {
          const data = await res.json();
          // v4.2.0 (auditoría M-7): updater funcional — el closure capturaba
          // el marketForm del momento del click y borraba lo tecleado
          // durante la subida
          setMarketForm((prev) => ({ ...prev, imageUrl: data.url }));
          toast.success('Imagen subida');
        } else {
          toast.error('Error al subir imagen');
          setPreviewImage(null);
        }
        setUploadingImage(false);
      };
      // Fase 3 (PG-23): procesar la imagen ANTES de subir — reduce
      // fotos de cámara (12 MP / 5 MB → ~0,3-0,4 MB) en el cliente;
      // ante cualquier fallo devuelve el archivo original intacto
      const prepared = await prepareImageForUpload(file);
      reader.readAsDataURL(prepared.blob);
    } catch {
      setUploadingImage(false);
      toast.error('Error de conexión');
    }
  };

  // Cargar datos (sync offline v3.9.0: cache-first + espejo en cada lectura;
  // el resumen se computa localmente desde el espejo cuando no hay red)
  useEffect(() => {
    async function loadData() {
      // 1. Espejo local al instante (offline incluido)
      try {
        const [txRows, pigeonRows] = await Promise.all([
          getCachedRows('transactions'),
          getCachedRows('pigeons'),
        ]);
        if (txRows.length > 0) {
          const byId = pigeonsByIdMap(pigeonRows);
          const adapted = txRows.map((t) => toTransactionData(t, byId));
          setTransactions(adapted);
          setSummary(transactionsSummary(adapted));
        }
      } catch { /* espejo no disponible */ }

      // 2. Refresco online
      setLoading(true);
      try {
        // Fase 3 (PG-21): transacciones por páginas acotadas (cursor);
        // el resumen sigue por apiFetch (respuesta única agregada)
        const [rows, sumRes] = await Promise.all([
          fetchAllPages<TransactionMirrorData>('/api/transactions'),
          apiFetch('/api/transactions/summary'),
        ]);

        setTransactions(rows);
        void cacheRows('transactions', rows);
        if (sumRes.ok) {
          setSummary(await sumRes.json());
        } else {
          // summary caído: computarlo de las filas recién traídas
          setSummary(transactionsSummary(rows));
        }
      } catch (error) {
        // Sin red: el espejo local (si se cargó arriba) queda en pantalla
        console.error(error);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  // Cargar listings del mercado (Fase C4: caché de solo-lectura con TTL 24 h)
  // Sprint 2: primera página de a MARKET_PAGE_SIZE (el servidor también
  // aplica 60 por defecto, pero se pide explícito para que el tamaño de
  // página viva en un solo sitio legible)
  const loadMarket = async () => {
    setMarketLoading(true);
    try {
      const cached = await readGlobalCache<any[]>('market');
      if (cached) {
        setMarketListings(cached.data);
        setMarketCacheAge(cached.ageMs);
        setMarketHasMore(cached.data.length === MARKET_PAGE_SIZE);
      }
    } catch { /* sin caché */ }
    try {
      const res = await apiFetch(`/api/market?limit=${MARKET_PAGE_SIZE}`);
      if (res.ok) {
        const fresh = await res.json();
        setMarketListings(fresh);
        // Heurística estándar de paginación con array plano: si llegaron
        // exactamente MARKET_PAGE_SIZE filas, asumir que hay más
        setMarketHasMore(fresh.length === MARKET_PAGE_SIZE);
        setMarketCacheAge(null);
        void writeGlobalCache('market', fresh);
      }
    } catch { /* silent: la caché (si la hay) queda en pantalla */ }
    finally { setMarketLoading(false); }
  };

  // Sprint 2: encadenar la siguiente página del mercado bajo demanda
  const loadMoreMarket = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await apiFetch(`/api/market?limit=${MARKET_PAGE_SIZE}&offset=${marketListings.length}`);
      if (res.ok) {
        const more: any[] = await res.json();
        const merged = [...marketListings, ...more];
        setMarketListings(merged);
        setMarketHasMore(more.length === MARKET_PAGE_SIZE);
        void writeGlobalCache('market', merged);
      }
    } catch { toast.error('Error al cargar más'); }
    finally { setLoadingMore(false); }
  };

  // Cargar palomas activas del usuario para selector de venta
  const loadUserPigeons = async () => {
    try {
      // Fase 3 (PG-21): selector completo por páginas acotadas (cursor)
      setUserPigeons(await fetchAllPages('/api/pigeons?status=ACTIVE'));
    } catch { /* silent */ }
  };

  // V5 Fase F (P6-4): tira de destacados del mercado (sin caché — el
  // destacado CADUCA por tiempo y no vale un banner viejo).
  const loadFeaturedStrip = async () => {
    try {
      const res = await apiFetch('/api/market/featured');
      if (res.ok) {
        setFeaturedListings(await res.json());
      }
    } catch { /* silent: la tira es opcional */ }
  };

  // V5 Fase F (P6-4): destacar un anuncio propio (Pro) por 7 días.
  const handleFeatureListing = async (listingId: string) => {
    try {
      const res = await apiFetch(`/api/market/${listingId}/feature`, { method: 'POST' });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        toast.success('Anuncio destacado por 7 días');
        loadMarket();
        loadFeaturedStrip();
      } else if (res.status === 402) {
        toast.error(data?.error ?? 'Destacar anuncios es una función del plan Pro');
      } else {
        toast.error(data?.error ?? 'No se pudo destacar el anuncio');
      }
    } catch { toast.error('No se pudo destacar el anuncio'); }
  };

  useEffect(() => {
    if (mainTab === 'market') {
      // Microtask: difiere el setMarketLoading(true) síncrono fuera del effect
      queueMicrotask(() => {
        void loadMarket();
        void loadUserPigeons();
        // V5 Fase F (P6-4): tira «Destacados» — anuncios con destacado
        // vigente encabezan el mercado (máx 6, caducan solos).
        void loadFeaturedStrip();
      });
    }
  }, [mainTab]);

  // Publicar en mercado
  const handlePublish = async () => {
    if (!marketForm.title.trim() || !marketForm.price) {
      toast.error('Título y precio son obligatorios');
      return;
    }
    try {
      const res = await apiFetch('/api/market', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...marketForm,
          pigeonId: marketForm.type === 'PIGEON' ? (marketForm.pigeonId || undefined) : undefined,
        }),
      });
      if (res.ok) {
        toast.success('Publicado en el mercado');
        setShowMarketForm(false);
        setMarketForm({ type: 'PIGEON', title: '', description: '', price: '', currency: 'USD', contactInfo: '', imageUrl: '', pigeonId: '' });
        setPreviewImage(null);
        loadMarket();
      }
    } catch { toast.error('Error al publicar'); }
  };

  // Marcar como vendido - si es paloma vinculada, dar de baja en el palomar
  const handleMarkSold = async (listing: any) => {
    try {
      // 1. Marcar como vendido en el mercado
      const res = await apiFetch(`/api/market/${listing.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sold' }),
      });

      if (res.ok) {
        // 2. Si es tipo PIGEON y tiene pigeonId vinculado, dar de baja
        if (listing.type === 'PIGEON' && listing.pigeonId) {
          try {
            const bajaRes = await apiFetch(`/api/pigeons/${listing.pigeonId}/baja`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                type: 'SALE',
                reason: `Vendida vía mercado: ${listing.title}`,
              }),
            });
            if (bajaRes.ok) {
              toast.success('Vendida y dada de baja del palomar');
            } else {
              toast.warning('Vendida — la baja falló: revísala en Mi Palomar');
            }
            toast.success('Vendida y dada de baja del palomar');
          } catch {
            toast.success('Vendida (no se pudo dar de baja automáticamente)');
          }
        } else {
          toast.success('Marcado como vendido');
        }
        loadMarket();
      }
    } catch { toast.error('Error'); }
  };

  // Cancelar publicación
  const handleCancelListing = async (id: string) => {
    try {
      const res = await apiFetch(`/api/market/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel' }),
      });
      if (res.ok) {
        toast.success('Publicación cancelada');
        loadMarket();
      }
    } catch { toast.error('Error'); }
  };

  const formatMoney = (amount: number) =>
    `$${amount.toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen relative pb-32"
    >
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      {/* Cabecera Statify */}
      <div className="px-5 pt-8 pb-4">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <h1 className="text-2xl font-black text-foreground tracking-tighter flex items-center gap-2 uppercase">
              Finanzas <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-500 border-none text-[8px] font-black px-1.5 py-0">MÓDULO 6</Badge>
            </h1>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-[0.2em]">Gestión de Compra y Venta</p>
          </div>
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate('compra-venta-add')}
            className="size-11 rounded-2xl bg-gradient-to-br from-emerald-600 to-green-600 text-white shadow-lg flex items-center justify-center p-0.5"
          >
             <Plus className="size-6" />
          </motion.button>
        </div>
      </div>

      {/* KPI Dashboard - Mini Balance */}
      <div className="px-5 sm:px-8 lg:px-12 mb-6 grid grid-cols-3 gap-3">
         <div className="flex flex-col items-center justify-center p-3 glass-card text-center border-b-2 border-b-emerald-500/20">
            <ArrowUpRight className="size-3.5 text-emerald-500 mb-1" />
            <span className="text-sm font-black text-emerald-500">{formatMoney(summary?.totalIncome || 0)}</span>
            <span className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Ingresos</span>
         </div>
         <div className="flex flex-col items-center justify-center p-3 glass-card text-center border-b-2 border-b-red-500/20">
            <ArrowDownLeft className="size-3.5 text-red-500 mb-1" />
            <span className="text-sm font-black text-red-500">{formatMoney(summary?.totalExpenses || 0)}</span>
            <span className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Gastos</span>
         </div>
         <div className="flex flex-col items-center justify-center p-3 glass-card text-center border-b-2 border-b-primary/20">
            <DollarSign className="size-3.5 text-primary mb-1" />
            <span className={`text-sm font-black ${(summary?.netBalance || 0) >= 0 ? 'text-foreground' : 'text-red-500'}`}>
              {formatMoney(summary?.netBalance || 0)}
            </span>
            <span className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Balance</span>
         </div>
      </div>

      {/* Tabs Principales: Transacciones vs Mercado vs Comunidad (V5 Fase F) */}
      <div className="px-5 sm:px-8 lg:px-12">
        <Tabs value={mainTab} onValueChange={(v) => { haptic.tick(); setMainTab(v); }} className="space-y-4">
          <TabsList className="grid w-full grid-cols-3 h-12 bg-muted/30 p-1.5 rounded-2xl border border-border/10 backdrop-blur-sm">
            <TabsTrigger value="transactions" className="rounded-xl text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm">
              Mis Transacciones
            </TabsTrigger>
            <TabsTrigger value="market" className="rounded-xl text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-background data-[state=active]:text-amber-500 data-[state=active]:shadow-sm flex items-center gap-1.5 justify-center">
              <Store className="size-3" /> Mercado
            </TabsTrigger>
            {/* V5 Fase F (P6, plan V5 §6.6): pestaña Comunidad —
                subastas, «se busca» y perfil público con insignias. */}
            <TabsTrigger value="comunidad" className="rounded-xl text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-background data-[state=active]:text-fuchsia-500 data-[state=active]:shadow-sm flex items-center gap-1.5 justify-center">
              <Users className="size-3" /> Comunidad
            </TabsTrigger>
          </TabsList>

          {/* TAB: MIS TRANSACCIONES */}
          <TabsContent value="transactions" className="space-y-4">
            <div className="relative group">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-emerald-500 transition-colors" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar transacción..."
                className="pl-11 h-12 rounded-2xl glass-card border-none text-sm font-medium"
              />
            </div>

            {/* Sub-tabs: Todos, Compras, Ventas */}
            <Tabs defaultValue="ALL">
              <TabsList className="w-full h-10 bg-muted/30 p-1 rounded-xl">
                <TabsTrigger value="ALL" className="flex-1 rounded-lg text-[9px] font-black uppercase">Todos</TabsTrigger>
                <TabsTrigger value="PURCHASE" className="flex-1 rounded-lg text-[9px] font-black uppercase">Compras</TabsTrigger>
                <TabsTrigger value="SALE" className="flex-1 rounded-lg text-[9px] font-black uppercase">Ventas</TabsTrigger>
              </TabsList>

              {['ALL', 'PURCHASE', 'SALE'].map((tabValue) => (
                <TabsContent key={tabValue} value={tabValue} className="mt-4">
                  <AnimatePresence mode="wait">
                    {loading ? (
                      <div className="space-y-3">
                        {[1,2,3].map(i => <Skeleton key={i} className="h-20 w-full rounded-2xl" />)}
                      </div>
                    ) : (
                      <motion.div variants={containerVariants} initial="hidden" animate="show" className="responsive-grid">
                        {transactions
                           .filter(t => tabValue === 'ALL' || t.type === tabValue)
                           .filter(t => !searchTerm || (
                             (t.pigeonName && t.pigeonName.toLowerCase().includes(searchTerm.toLowerCase())) ||
                             (t.articleName && t.articleName.toLowerCase().includes(searchTerm.toLowerCase()))
                           ))
                           .length === 0 ? (
                             <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
                               <div className="size-20 rounded-3xl bg-muted/30 flex items-center justify-center">
                                 <DollarSign className="size-10 text-muted-foreground/30" />
                               </div>
                               <p className="text-xs text-muted-foreground font-bold uppercase tracking-widest">Sin registros encontrados</p>
                             </div>
                           ) : (
                             transactions
                               .filter(t => tabValue === 'ALL' || t.type === tabValue)
                               .filter(t => !searchTerm || (
                                 (t.pigeonName && t.pigeonName.toLowerCase().includes(searchTerm.toLowerCase())) ||
                                 (t.articleName && t.articleName.toLowerCase().includes(searchTerm.toLowerCase()))
                               ))
                               .map((tx, i) => (
                                 <TransactionCard key={tx.id} {...tx} />
                               ))
                           )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </TabsContent>
              ))}
            </Tabs>
          </TabsContent>

          {/* TAB: MERCADO COMÚN */}
          <TabsContent value="market" className="space-y-4">
            {marketCacheAge != null && marketListings.length > 0 && (
              <StaleDataBanner ageMs={marketCacheAge} />
            )}
            {/* Botón publicar */}
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">
                {marketListings.length} publicaciones activas
              </p>
              <Button
                onClick={() => { haptic.tick(); setShowMarketForm(!showMarketForm); }}
                className="btn-neon text-white font-black text-[9px] uppercase tracking-widest rounded-xl h-9 px-4"
              >
                <Plus className="size-3.5 mr-1" />
                Publicar
              </Button>
            </div>

            {/* Formulario de publicación */}
            <AnimatePresence>
              {showMarketForm && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="glass-card-premium rounded-3xl p-5 space-y-4 holo-border">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-black uppercase tracking-widest">Nueva Publicación</h3>
                      <button onClick={() => setShowMarketForm(false)} className="text-muted-foreground hover:text-foreground">
                        <X className="size-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">Tipo</Label>
                        <select
                          value={marketForm.type}
                          onChange={e => setMarketForm({ ...marketForm, type: e.target.value, pigeonId: e.target.value === 'PIGEON' ? marketForm.pigeonId : '' })}
                          className="w-full h-10 rounded-xl bg-background/50 border border-border/50 px-3 text-sm font-bold"
                        >
                          <option value="PIGEON">🐦 Paloma</option>
                          <option value="ARTICLE">📦 Artículo</option>
                        </select>
                      </div>
                      <div className="space-y-2">
                        <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">Precio</Label>
                        <Input
                          type="number"
                          value={marketForm.price}
                          onChange={e => setMarketForm({ ...marketForm, price: e.target.value })}
                          placeholder="0.00"
                          className="bg-background/50"
                        />
                      </div>
                    </div>

                    {/* Selector de paloma del palomar (solo si tipo=PIGEON) */}
                    {marketForm.type === 'PIGEON' && (
                      <div className="space-y-2">
                        <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">
                          Vincular a paloma del palomar (opcional)
                        </Label>
                        <select
                          value={marketForm.pigeonId}
                          onChange={e => {
                            const pigeonId = e.target.value;
                            setMarketForm({ ...marketForm, pigeonId });
                            // Auto-completar título si está vacío
                            if (pigeonId) {
                              const pigeon = userPigeons.find(p => p.id === pigeonId);
                              if (pigeon && !marketForm.title.trim()) {
                                setMarketForm(prev => ({ ...prev, title: pigeon.name, imageUrl: pigeon.photo || prev.imageUrl }));
                                if (pigeon.photo) setPreviewImage(pigeon.photo);
                              }
                            }
                          }}
                          className="w-full h-10 rounded-xl bg-background/50 border border-border/50 px-3 text-sm font-bold"
                        >
                          <option value="">Sin vincular (datos manuales)</option>
                          {userPigeons.map(p => (
                            <option key={p.id} value={p.id}>
                              {p.name} · {p.color} · {p.sex === 'MALE' ? '♂' : p.sex === 'FEMALE' ? '♀' : '?'}
                            </option>
                          ))}
                        </select>
                        {marketForm.pigeonId && (
                          <p className="text-[9px] font-bold text-amber-500 uppercase tracking-widest flex items-center gap-1">
                            ⚠️ Al venderse, esta paloma se dará de baja del palomar automáticamente
                          </p>
                        )}
                      </div>
                    )}

                    <div className="space-y-2">
                      <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">Título</Label>
                      <Input
                        value={marketForm.title}
                        onChange={e => setMarketForm({ ...marketForm, title: e.target.value })}
                        placeholder="Ej: Paloma Campeona 2025"
                        className="bg-background/50"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">Descripción</Label>
                      <Textarea
                        value={marketForm.description}
                        onChange={e => setMarketForm({ ...marketForm, description: e.target.value })}
                        placeholder="Detalles del artículo o paloma..."
                        className="bg-background/50"
                        rows={2}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">Contacto (Telegram, teléfono...)</Label>
                      <Input
                        value={marketForm.contactInfo}
                        onChange={e => setMarketForm({ ...marketForm, contactInfo: e.target.value })}
                        placeholder="@usuario o +53 1234 5678"
                        className="bg-background/50"
                      />
                    </div>

                    {/* Subida de imagen */}
                    <div className="space-y-2">
                      <Label className="text-[10px] font-black uppercase tracking-widest opacity-50">Foto del artículo o paloma</Label>
                      <div className="relative">
                        {previewImage || marketForm.imageUrl ? (
                          <div className="relative w-full h-32 rounded-xl overflow-hidden">
                          <SafeImage
                            src={optimizedImageUrl(previewImage || marketForm.imageUrl, 600)}
                            alt="Preview"
                            className="w-full h-full object-cover"
                          />
                            <button
                              onClick={() => { setPreviewImage(null); setMarketForm({ ...marketForm, imageUrl: '' }); }}
                              className="absolute top-2 right-2 size-6 rounded-lg bg-destructive/80 flex items-center justify-center"
                            >
                              <X className="size-3 text-white" />
                            </button>
                          </div>
                        ) : (
                          <label className="flex flex-col items-center justify-center w-full h-32 rounded-xl border-2 border-dashed border-border/30 cursor-pointer hover:border-primary/50 transition-colors bg-background/30">
                            {uploadingImage ? (
                              <Loader2 className="size-6 text-primary animate-spin" />
                            ) : (
                              <>
                                <Camera className="size-6 text-muted-foreground/50 mb-1" />
                                <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest">Subir foto</span>
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleMarketImageUpload}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    </div>

                    <Button onClick={handlePublish} className="w-full btn-neon text-white font-black uppercase tracking-widest text-xs h-12">
                      Publicar en Mercado
                    </Button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Listado del mercado */}
            {/* V5 Fase F (P6-4): tira «Destacados» — anuncios con destacado
                vigente encabezan el mercado (horizontal, máx 6). */}
            {!marketLoading && featuredListings.length > 0 && (
              <div className="space-y-2">
                <p className="text-[10px] font-black uppercase tracking-widest text-amber-500 flex items-center gap-1.5">
                  <Sparkles className="size-3.5" /> Destacados
                </p>
                <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1 snap-x">
                  {featuredListings.map((listing) => (
                    <div
                      key={listing.id}
                      className="snap-start shrink-0 w-44 glass-card-premium p-3 holo-border relative overflow-hidden"
                    >
                      <Badge className="absolute top-2 right-2 z-10 bg-amber-500/20 text-amber-500 border border-amber-500/30 text-[7px] font-black uppercase h-4 px-1.5">
                        ★
                      </Badge>
                      {listing.imageUrl || listing.pigeon?.photo ? (
                        <div className="w-full h-20 rounded-lg overflow-hidden mb-2 bg-muted/30">
                          <img
                            src={optimizedImageUrl(listing.imageUrl || listing.pigeon?.photo, 300) ?? undefined}
                            alt={listing.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      ) : (
                        <div className="w-full h-20 rounded-lg mb-2 flex items-center justify-center bg-amber-500/5">
                          {listing.type === 'PIGEON' ? <Bird className="size-8 text-primary/30" strokeWidth={1} /> : <Package className="size-8 text-amber-500/30" strokeWidth={1} />}
                        </div>
                      )}
                      <p className="text-xs font-black truncate uppercase">{listing.title}</p>
                      <p className="text-[9px] text-muted-foreground truncate">
                        {listing.seller?.loftName || listing.seller?.username || 'Anónimo'}
                      </p>
                      <p className="text-sm font-black text-amber-500 mt-1">
                        {listing.currency === 'USD' ? '$' : ''}{listing.price}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {marketLoading ? (
              <div className="flex justify-center py-20"><Loader2 className="size-8 text-amber-500 animate-spin" /></div>
            ) : marketListings.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <div className="size-20 rounded-3xl bg-amber-500/10 flex items-center justify-center mb-4">
                  <Store className="size-10 text-amber-500/50" />
                </div>
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Sin publicaciones activas</p>
                <p className="text-[10px] text-muted-foreground/60 mt-1">Sé el primero en publicar</p>
              </div>
            ) : (
              <div className="responsive-grid">
                {marketListings.map((listing, i) => (
                  <motion.div
                    key={listing.id}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.05 }}
                    whileTap={{ scale: 0.97 }}
                    whileHover={{ y: -4 }}
                    className="glass-card-premium group cursor-pointer overflow-hidden holo-border"
                  >
                    <div className="p-4 relative z-10">
                      {/* Imagen o placeholder */}
                      {listing.imageUrl || listing.pigeon?.photo ? (
                        <div className="w-full h-32 rounded-xl overflow-hidden mb-3 bg-muted/30">
                          <img
                            src={optimizedImageUrl(listing.imageUrl || listing.pigeon?.photo, 600) ?? undefined}
                            alt={listing.title}
                            className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                          />
                        </div>
                      ) : (
                        <div className="w-full h-32 rounded-xl mb-3 flex items-center justify-center"
                          style={{ background: 'linear-gradient(135deg, oklch(0.18 0.03 280), oklch(0.22 0.04 295))' }}
                        >
                          {listing.type === 'PIGEON' ? (
                            <Bird className="size-12 text-primary/30" strokeWidth={1} />
                          ) : (
                            <Package className="size-12 text-amber-500/30" strokeWidth={1} />
                          )}
                        </div>
                      )}

                      <div className="flex items-start justify-between mb-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-black text-foreground truncate uppercase tracking-tight">{listing.title}</h3>
                          <p className="text-[10px] font-bold text-muted-foreground truncate">
                            por {listing.seller?.loftName || listing.seller?.username || 'Anónimo'}
                          </p>
                          {/* V5 Fase F (P6-3): reputación del vendedor
                              «visible en el anuncio» — ⭐ promedio (n) como
                              vendedor de subastas verificadas. */}
                          {listing.sellerReputation?.seller?.count > 0 && (
                            <p className="text-[9px] font-bold text-amber-600 dark:text-amber-400 flex items-center gap-0.5">
                              <Star className="size-2.5 fill-amber-400 text-amber-500" />
                              {listing.sellerReputation.seller.avg.toFixed(1)} ({listing.sellerReputation.seller.count})
                            </p>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <Badge className={`border-none text-[8px] font-black uppercase h-4 px-1.5 ${
                            listing.type === 'PIGEON' ? 'bg-primary/10 text-primary' : 'bg-amber-500/10 text-amber-500'
                          }`}>
                            {listing.type === 'PIGEON' ? '🐦' : '📦'}
                          </Badge>
                          {/* P6-4: chip de destacado vigente en la tarjeta */}
                          {listing.featuredUntil && new Date(listing.featuredUntil) > new Date() && (
                            <Badge className="bg-amber-500/20 text-amber-500 border border-amber-500/30 text-[7px] font-black uppercase h-4 px-1.5">
                              ★ destacado
                            </Badge>
                          )}
                        </div>
                      </div>

                      {listing.description && (
                        <p className="text-[10px] text-muted-foreground line-clamp-2 mb-2">{listing.description}</p>
                      )}

                      <div className="flex items-center justify-between pt-2 border-t border-border/20">
                        <span className="text-lg font-black text-amber-500">
                          {listing.currency === 'USD' ? '$' : ''}{listing.price}
                        </span>
                        <div className="flex items-center gap-2 text-[9px] text-muted-foreground">
                          <Eye className="size-3" /> {listing.views}
                        </div>
                      </div>

                      {/* Acciones del vendedor */}
                      {listing.isOwner && (
                        <div className="flex gap-2 mt-3">
                          <Button
                            onClick={() => handleMarkSold(listing)}
                            className="flex-1 h-8 bg-success/10 text-success hover:bg-success/20 text-[9px] font-black uppercase tracking-widest rounded-lg"
                          >
                            Vendido
                          </Button>
                          <Button
                            onClick={() => handleCancelListing(listing.id)}
                            className="flex-1 h-8 bg-destructive/10 text-destructive hover:bg-destructive/20 text-[9px] font-black uppercase tracking-widest rounded-lg"
                          >
                            Cancelar
                          </Button>
                          {/* V5 Fase F (P6-4): destacar por 7 días (Pro) — solo
                              si aún no está vigente el destacado. */}
                          {!(listing.featuredUntil && new Date(listing.featuredUntil) > new Date()) && (
                            <Button
                              onClick={() => handleFeatureListing(listing.id)}
                              className="flex-1 h-8 bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 text-[9px] font-black uppercase tracking-widest rounded-lg"
                            >
                              ★ Destacar
                            </Button>
                          )}
                        </div>
                      )}

                      {/* Info de contacto para compradores */}
                      {!listing.isOwner && listing.contactInfo && (
                        <div className="mt-3 p-2 rounded-xl bg-primary/5 border border-primary/10 text-center">
                          <p className="text-[9px] font-bold text-primary uppercase tracking-widest">
                            Contacto: {listing.contactInfo}
                          </p>
                        </div>
                      )}
                    </div>
                  </motion.div>
                ))}
              </div>
            )}

            {/* Sprint 2: siguiente página del mercado bajo demanda */}
            {!marketLoading && marketHasMore && (
              <div className="flex justify-center mt-6">
                <Button
                  onClick={loadMoreMarket}
                  disabled={loadingMore}
                  className="h-10 px-6 bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 text-[10px] font-black uppercase tracking-widest rounded-xl border border-amber-500/20"
                >
                  {loadingMore
                    ? <Loader2 className="size-4 animate-spin" />
                    : <ChevronDown className="size-4" />}
                  {loadingMore ? 'Cargando…' : 'Cargar más'}
                </Button>
              </div>
            )}
          </TabsContent>

          {/* TAB: COMUNIDAD (V5 Fase F, P6) — subastas + «se busca» +
              perfil público e insignias. Sub-pestañas con carga propia
              (las secciones viven en el servidor — función ONLINE
              declarada). */}
          <TabsContent value="comunidad" className="space-y-4">
            <Tabs defaultValue="subastas">
              <TabsList className="w-full h-10 bg-muted/30 p-1 rounded-xl">
                <TabsTrigger value="subastas" className="flex-1 rounded-lg text-[9px] font-black uppercase">Subastas</TabsTrigger>
                <TabsTrigger value="sebusca" className="flex-1 rounded-lg text-[9px] font-black uppercase">Se busca</TabsTrigger>
                <TabsTrigger value="perfil" className="flex-1 rounded-lg text-[9px] font-black uppercase">Perfil e insignias</TabsTrigger>
              </TabsList>
              <TabsContent value="subastas" className="mt-4">
                <SubastasSection />
              </TabsContent>
              <TabsContent value="sebusca" className="mt-4">
                <SeBuscaSection />
              </TabsContent>
              <TabsContent value="perfil" className="mt-4">
                <PerfilPublicoSection />
              </TabsContent>
            </Tabs>
          </TabsContent>
        </Tabs>
      </div>

      {/* FAB Smart */}
      <AnimatePresence>
        {transactions.length > 5 && (
          <motion.button
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate('compra-venta-add')}
            className="fixed bottom-24 right-5 z-40 size-14 rounded-2xl bg-gradient-to-br from-emerald-600 to-green-600 text-white shadow-2xl shadow-emerald-500/40 flex items-center justify-center"
          >
            <Plus className="size-7" />
          </motion.button>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
