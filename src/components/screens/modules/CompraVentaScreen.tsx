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
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useAppStore } from '@/store/app-store';
import { TransactionCard } from '@/components/transaction/TransactionCard';
import { apiFetch } from '@/lib/api';

// ============================================
// Tipos
// ============================================
interface TransactionData {
  id: string;
  type: string;
  itemType: string;
  value: number;
  contact: string | null;
  observations: string | null;
  createdAt: string;
  pigeonId: string | null;
  pigeonName: string | null;
  pigeonColor: string | null;
  articleName: string | null;
  articleCategory: string | null;
  pigeon: {
    id: string;
    name: string;
    color: string;
    photo: string | null;
    status: string;
  } | null;
}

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
export function CompraVentaScreen() {
  const navigate = useAppStore((s) => s.navigate);

  const [loading, setLoading] = useState(true);
  const [transactions, setTransactions] = useState<TransactionData[]>([]);
  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  // Cargar datos
  useEffect(() => {
    async function loadData() {
      setLoading(true);
      try {
        const [txRes, sumRes] = await Promise.all([
          apiFetch('/api/transactions'),
          apiFetch('/api/transactions/summary'),
        ]);

        if (txRes.ok) setTransactions(await txRes.json());
        if (sumRes.ok) setSummary(await sumRes.json());
      } catch (error) {
        console.error(error);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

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

      {/* Tabs Modernas */}
      <div className="px-5">
        <Tabs defaultValue="ALL" className="space-y-6">
          <TabsList className="w-full h-12 bg-muted/30 p-1.5 rounded-2xl border border-border/10 backdrop-blur-sm">
            <TabsTrigger 
              value="ALL" 
              className="flex-1 rounded-xl text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm"
            >
              Todos
            </TabsTrigger>
            <TabsTrigger 
              value="PURCHASE" 
              className="flex-1 rounded-xl text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-background data-[state=active]:text-red-500 data-[state=active]:shadow-sm"
            >
              Compras
            </TabsTrigger>
            <TabsTrigger 
              value="SALE" 
              className="flex-1 rounded-xl text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-background data-[state=active]:text-emerald-500 data-[state=active]:shadow-sm"
            >
              Ventas
            </TabsTrigger>
          </TabsList>

          <div className="space-y-4">
             <div className="relative group">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-emerald-500 transition-colors" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar transacción..."
                  className="pl-11 h-12 rounded-2xl glass-card border-none text-sm font-medium"
                />
             </div>

             {['ALL', 'PURCHASE', 'SALE'].map((tabValue) => (
                <TabsContent key={tabValue} value={tabValue} className="mt-0">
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
          </div>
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
