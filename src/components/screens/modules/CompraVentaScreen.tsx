// ============================================
// COMPRA VENTA SCREEN - Módulo 6 - PalomaGest
// Pantalla principal del módulo de Compra y Venta.
// Muestra:
//   - Cabecera con título y botón de agregar (+)
//   - Tarjetas de balance resumen (ingresos, gastos, balance)
//   - Tabs de filtro: Todos, Compras, Ventas
//   - Lista de transacciones con TransactionCard
//   - Estado vacío con mensaje alentador cuando no hay datos
//   - Barra de búsqueda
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
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAppStore } from '@/store/app-store';
import { TransactionCard } from '@/components/transaction/TransactionCard';
import { apiFetch } from '@/lib/api';

// ============================================
// Interfaz para los datos de la transacción de la API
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
  articleDescription: string | null;
  pigeon: {
    id: string;
    name: string;
    color: string;
    photo: string | null;
    status: string;
  } | null;
}

// ============================================
// Interfaz para el resumen financiero
// ============================================
interface FinancialSummary {
  totalIncome: number;
  totalExpenses: number;
  netBalance: number;
}

// ============================================
// Tabs de filtro disponibles
// ============================================
type FilterTab = 'ALL' | 'PURCHASE' | 'SALE';

const FILTER_TABS: { value: FilterTab; label: string; icon: React.ElementType }[] = [
  { value: 'ALL', label: 'Todos', icon: LayoutList },
  { value: 'PURCHASE', label: 'Compras', icon: ShoppingCart },
  { value: 'SALE', label: 'Ventas', icon: ShoppingBag },
];

export function CompraVentaScreen() {
  const navigate = useAppStore((s) => s.navigate);

  const [loading, setLoading] = useState(true);
  const [transactions, setTransactions] = useState<TransactionData[]>([]);
  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('ALL');

  // ============================================
  // Cargar transacciones y resumen financiero
  // ============================================
  useEffect(() => {
    async function loadData() {
      setLoading(true);
      try {
        const [txRes, sumRes] = await Promise.all([
          apiFetch('/api/transactions'),
          apiFetch('/api/transactions/summary'),
        ]);

        if (txRes.ok) {
          setTransactions(await txRes.json());
        }
        if (sumRes.ok) {
          setSummary(await sumRes.json());
        }
      } catch (error) {
        console.error('Error al cargar transacciones:', error);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  // ============================================
  // Filtrar transacciones según tab y búsqueda
  // ============================================
  const filteredTransactions = useMemo(() => {
    let result = transactions;

    // Filtrar por tipo
    if (activeTab !== 'ALL') {
      result = result.filter((t) => t.type === activeTab);
    }

    // Filtrar por búsqueda
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      result = result.filter(
        (t) =>
          (t.pigeonName && t.pigeonName.toLowerCase().includes(term)) ||
          (t.articleName && t.articleName.toLowerCase().includes(term)) ||
          (t.contact && t.contact.toLowerCase().includes(term))
      );
    }

    return result;
  }, [transactions, activeTab, searchTerm]);

  // ============================================
  // Formatear valor monetario
  // ============================================
  const formatMoney = (amount: number) =>
    `$${amount.toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

  // ============================================
  // Renderizar estado de carga
  // ============================================
  if (loading) {
    return (
      <div className="min-h-screen pb-6">
        <div className="px-4 pt-4 pb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Skeleton className="size-9 rounded-lg" />
            <Skeleton className="h-6 w-32" />
          </div>
        </div>
        <div className="px-4 mt-4 grid grid-cols-3 gap-3">
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
        </div>
        <div className="px-4 mt-4 flex gap-2">
          <Skeleton className="h-9 flex-1 rounded-lg" />
          <Skeleton className="h-9 flex-1 rounded-lg" />
          <Skeleton className="h-9 flex-1 rounded-lg" />
        </div>
        <div className="px-4 mt-4 space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.3 }}
      className="min-h-screen pb-6"
    >
      {/* Cabecera del módulo */}
      <div className="px-4 pt-4 pb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex items-center justify-center size-9 rounded-lg bg-emerald-500/10">
            <DollarSign className="size-[18px] text-emerald-500" />
          </div>
          <h1 className="text-xl font-bold text-foreground">Compra Venta</h1>
        </div>
        <motion.div whileTap={{ scale: 0.9 }}>
          <Button
            size="icon"
            className="rounded-lg bg-gradient-to-br from-emerald-500 to-green-500 text-white"
            onClick={() => navigate('compra-venta-add')}
          >
            <Plus className="size-5" />
          </Button>
        </motion.div>
      </div>

      {/* Tarjetas de balance resumen */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
        className="px-4 mt-4 grid grid-cols-3 gap-3"
      >
        {/* Ingresos */}
        <div className="glass-card p-3 text-center">
          <TrendingUp className="size-4 text-emerald-500 mx-auto mb-1" />
          <p className="text-lg font-bold text-emerald-500">
            {formatMoney(summary?.totalIncome ?? 0)}
          </p>
          <p className="text-[10px] text-muted-foreground">Ingresos</p>
        </div>
        {/* Gastos */}
        <div className="glass-card p-3 text-center">
          <TrendingDown className="size-4 text-red-500 mx-auto mb-1" />
          <p className="text-lg font-bold text-red-500">
            {formatMoney(summary?.totalExpenses ?? 0)}
          </p>
          <p className="text-[10px] text-muted-foreground">Gastos</p>
        </div>
        {/* Balance */}
        <div className="glass-card p-3 text-center">
          <DollarSign className={`size-4 mx-auto mb-1 ${(summary?.netBalance ?? 0) >= 0 ? 'text-emerald-500' : 'text-red-500'}`} />
          <p className={`text-lg font-bold ${(summary?.netBalance ?? 0) >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
            {formatMoney(summary?.netBalance ?? 0)}
          </p>
          <p className="text-[10px] text-muted-foreground">Balance</p>
        </div>
      </motion.div>

      {/* Tabs de filtro */}
      {transactions.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          className="px-4 mt-4 flex gap-2"
        >
          {FILTER_TABS.map((tab) => (
            <motion.button
              key={tab.value}
              whileTap={{ scale: 0.97 }}
              onClick={() => setActiveTab(tab.value)}
              className={`
                flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-all border
                ${activeTab === tab.value
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card text-foreground border-border hover:border-primary/50'
                }
              `}
            >
              <tab.icon className="size-3.5" />
              {tab.label}
            </motion.button>
          ))}
        </motion.div>
      )}

      {/* Barra de búsqueda */}
      {transactions.length > 0 && (
        <div className="px-4 mt-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              placeholder="Buscar transacción..."
              className="pl-9 rounded-lg glass-card border-0"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
      )}

      {/* Lista de transacciones */}
      {filteredTransactions.length > 0 ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.2 }}
          className="px-4 mt-4 space-y-3"
        >
          <AnimatePresence mode="popLayout">
            {filteredTransactions.map((tx, index) => (
              <motion.div
                key={tx.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ delay: index * 0.03 }}
              >
                <TransactionCard
                  type={tx.type}
                  itemType={tx.itemType}
                  itemName={tx.itemType === 'PIGEON' ? (tx.pigeonName || 'Paloma') : (tx.articleName || 'Artículo')}
                  value={tx.value}
                  createdAt={tx.createdAt}
                  articleCategory={tx.articleCategory}
                  pigeon={tx.pigeon}
                  contact={tx.contact}
                />
              </motion.div>
            ))}
          </AnimatePresence>
        </motion.div>
      ) : (
        /* Estado vacío */
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="flex flex-col items-center justify-center px-4 mt-10"
        >
          <motion.div
            animate={{ y: [0, -8, 0] }}
            transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
            className="size-20 rounded-2xl bg-gradient-to-br from-emerald-500/10 to-green-500/10 flex items-center justify-center mb-4"
          >
            <DollarSign className="size-10 text-emerald-500/40" strokeWidth={1.5} />
          </motion.div>
          <h2 className="text-lg font-semibold text-foreground">
            {searchTerm || activeTab !== 'ALL' ? 'Sin resultados' : 'No hay datos aún'}
          </h2>
          <p className="text-sm text-muted-foreground text-center mt-1 max-w-[250px]">
            {searchTerm || activeTab !== 'ALL'
              ? 'No se encontraron transacciones con los filtros actuales'
              : 'Registra tu primera compra o venta para llevar control financiero'}
          </p>
          {!searchTerm && activeTab === 'ALL' && (
            <Button
              className="mt-4 rounded-lg bg-gradient-to-r from-emerald-500 to-green-500 text-white"
              onClick={() => navigate('compra-venta-add')}
            >
              <Plus className="size-4 mr-1" />
              Nueva Transacción
            </Button>
          )}
        </motion.div>
      )}
    </motion.div>
  );
}
