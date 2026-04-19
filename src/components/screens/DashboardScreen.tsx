// ============================================
// DASHBOARD SCREEN - Pantalla Principal - PalomaGest
// Pantalla central de la app que muestra:
// - Saludo personalizado basado en la hora del día
// - Tarjetas resumen con datos reales de la API
// - Acciones rápidas (agregar paloma, reproducción, tratamiento)
// - Feed de actividad reciente (últimas 5 acciones)
//
// Diseño: glassmorphism, animaciones escalonadas con Framer Motion
// ============================================
'use client';

import { useMemo, useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Bird,
  Heart,
  Pill,
  Target,
  Plus,
  TrendingUp,
  Clock,
  Activity,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/store/app-store';
import { apiFetch } from '@/lib/api';

// ============================================
// Variantes de animación para elementos escalonados
// ============================================
const staggerContainer = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.08,
    },
  },
};

const staggerItem = {
  hidden: { opacity: 0, y: 15 },
  show: { opacity: 1, y: 0, transition: { duration: 0.3 } },
};

// ============================================
// Tipo de datos del dashboard
// ============================================
interface DashboardStats {
  totalPigeons: number;
  activePigeons: number;
  activeBreedings: number;
  recentTreatments: number;
  capturesThisMonth: number;
}

// ============================================
// Tipo de actividad reciente
// ============================================
interface RecentActivityItem {
  text: string;
  time: string;
  icon: React.ElementType;
  color: string;
}

// ============================================
// Componente Dashboard
// ============================================
export function DashboardScreen() {
  // Datos del usuario desde el store
  const userData = useAppStore((s) => s.userData);
  const navigate = useAppStore((s) => s.navigate);

  // Estado de datos del dashboard
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [activities, setActivities] = useState<RecentActivityItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Saludo basado en la hora del día
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return '¡Buenos días';
    if (hour < 18) return '¡Buenas tardes';
    return '¡Buenas noches';
  }, []);

  // Nombre del usuario para el saludo
  const displayName = userData?.username || 'Usuario';

  // ============================================
  // Cargar datos del dashboard y actividad reciente
  // ============================================
  useEffect(() => {
    async function loadDashboard() {
      try {
        // Cargar estadísticas
        const statsRes = await apiFetch('/api/dashboard/stats');
        if (statsRes.ok) {
          const statsData = await statsRes.json();
          setStats(statsData);
        }

        // Cargar actividad reciente: últimas 5 palomas + reproducciones + tratamientos + capturas
        const [pigeonsRes, breedingsRes, treatmentsRes, capturesRes] = await Promise.all([
          apiFetch('/api/pigeons?limit=5&sortBy=createdAt'),
          apiFetch('/api/breedings?limit=3'),
          apiFetch('/api/treatments?limit=3'),
          apiFetch('/api/captures?limit=3'),
        ]);

        const activitiesList: RecentActivityItem[] = [];

        // Procesar palomas recientes
        if (pigeonsRes.ok) {
          const pigeons = await pigeonsRes.json();
          pigeons.slice(0, 2).forEach((p: { name: string; createdAt: string }) => {
            activitiesList.push({
              text: `Paloma "${p.name}" registrada`,
              time: formatDate(p.createdAt),
              icon: Bird,
              color: 'text-blue-500',
            });
          });
        }

        // Procesar reproducciones recientes
        if (breedingsRes.ok) {
          const breedings = await breedingsRes.json();
          breedings.slice(0, 1).forEach((b: { male: { name: string }; female: { name: string }; createdAt: string }) => {
            activitiesList.push({
              text: `Reproducción: ${b.male?.name || '?'} × ${b.female?.name || '?'}`,
              time: formatDate(b.createdAt),
              icon: Heart,
              color: 'text-pink-500',
            });
          });
        }

        // Procesar tratamientos recientes
        if (treatmentsRes.ok) {
          const treatments = await treatmentsRes.json();
          treatments.slice(0, 1).forEach((t: { disease: string; createdAt: string }) => {
            activitiesList.push({
              text: `Tratamiento: ${t.disease}`,
              time: formatDate(t.createdAt),
              icon: Pill,
              color: 'text-orange-500',
            });
          });
        }

        // Procesar capturas recientes
        if (capturesRes.ok) {
          const captures = await capturesRes.json();
          captures.slice(0, 1).forEach((c: { capturedName: string; captureDate: string }) => {
            activitiesList.push({
              text: `Captura: "${c.capturedName}"`,
              time: formatDate(c.captureDate),
              icon: Target,
              color: 'text-cyan-500',
            });
          });
        }

        setActivities(activitiesList.slice(0, 5));
      } catch (err) {
        console.error('Error al cargar dashboard:', err);
      } finally {
        setLoading(false);
      }
    }
    loadDashboard();
  }, []);

  // Datos de las tarjetas resumen (usando datos reales o ceros)
  const summaryCards = [
    {
      label: 'Total Palomas',
      value: stats ? String(stats.totalPigeons) : '0',
      icon: Bird,
      color: 'text-blue-500',
      bgColor: 'bg-blue-50 dark:bg-blue-950/30',
    },
    {
      label: 'Reproducciones',
      value: stats ? String(stats.activeBreedings) : '0',
      icon: Heart,
      color: 'text-pink-500',
      bgColor: 'bg-pink-50 dark:bg-pink-950/30',
    },
    {
      label: 'Tratamientos',
      value: stats ? String(stats.recentTreatments) : '0',
      icon: Pill,
      color: 'text-orange-500',
      bgColor: 'bg-orange-50 dark:bg-orange-950/30',
    },
    {
      label: 'Capturas/Mes',
      value: stats ? String(stats.capturesThisMonth) : '0',
      icon: Target,
      color: 'text-cyan-500',
      bgColor: 'bg-cyan-50 dark:bg-cyan-950/30',
    },
  ];

  // Acciones rápidas del dashboard
  const quickActions = [
    {
      label: 'Agregar Paloma',
      icon: Bird,
      screen: 'mi-palomar-add' as const,
      gradient: 'from-blue-500 to-primary',
    },
    {
      label: 'Nueva Reproducción',
      icon: Heart,
      screen: 'reproduccion-add' as const,
      gradient: 'from-pink-500 to-rose-500',
    },
    {
      label: 'Nuevo Tratamiento',
      icon: Pill,
      screen: 'tratamientos-add' as const,
      gradient: 'from-orange-500 to-amber-500',
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="min-h-screen pb-6"
    >
      {/* Saludo personalizado */}
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
        className="px-4 pt-4 pb-2"
      >
        <h1 className="text-2xl font-bold text-foreground">
          {greeting}, {displayName}!
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Aquí está el resumen de tu palomar
        </p>
      </motion.div>

      {/* Tarjetas resumen en scroll horizontal */}
      <motion.div
        variants={staggerContainer}
        initial="hidden"
        animate="show"
        className="flex gap-3 px-4 overflow-x-auto pb-2 no-scrollbar"
      >
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <motion.div
              key={card.label}
              variants={staggerItem}
              whileTap={{ scale: 0.97 }}
              className="flex-shrink-0 glass-card p-4 min-w-[130px] cursor-pointer"
            >
              <div
                className={`inline-flex items-center justify-center size-9 rounded-lg ${card.bgColor} mb-2`}
              >
                <Icon className={`size-[18px] ${card.color}`} />
              </div>
              <p className={`text-2xl font-bold ${card.color}`}>
                {loading ? '...' : card.value}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {card.label}
              </p>
            </motion.div>
          );
        })}
      </motion.div>

      {/* Sección de acciones rápidas */}
      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.4 }}
        className="px-4 mt-5"
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <TrendingUp className="size-4 text-primary" />
            Acciones Rápidas
          </h2>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <motion.button
                key={action.label}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => navigate(action.screen)}
                className="flex flex-col items-center gap-2 p-3 glass-card"
              >
                <div
                  className={`inline-flex items-center justify-center size-10 rounded-xl bg-gradient-to-br ${action.gradient} shadow-sm`}
                >
                  <Plus className="size-5 text-white" />
                </div>
                <span className="text-[11px] text-foreground text-center leading-tight font-medium">
                  {action.label}
                </span>
              </motion.button>
            );
          })}
        </div>
      </motion.div>

      {/* Sección de actividad reciente */}
      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.5 }}
        className="px-4 mt-5"
      >
        <h2 className="text-sm font-semibold text-foreground flex items-center gap-1.5 mb-3">
          <Activity className="size-4 text-primary" />
          Actividad Reciente
        </h2>
        <div className="glass-card p-4">
          {loading ? (
            <div className="flex items-center justify-center py-4">
              <div className="size-5 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
            </div>
          ) : activities.length === 0 ? (
            <div className="flex items-center gap-3 py-2 text-sm text-muted-foreground">
              <Clock className="size-4 opacity-50" />
              <span>No hay actividad reciente</span>
            </div>
          ) : (
            <div className="space-y-2">
              {activities.map((activity, index) => {
                const Icon = activity.icon;
                return (
                  <div
                    key={index}
                    className="flex items-center gap-3 py-1.5"
                  >
                    <div className="size-7 rounded-lg bg-muted/50 flex items-center justify-center flex-shrink-0">
                      <Icon className={`size-3.5 ${activity.color}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-foreground truncate">{activity.text}</p>
                      <p className="text-[10px] text-muted-foreground">{activity.time}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </motion.div>

      {/* Tarjeta promocional */}
      {stats && stats.totalPigeons === 0 && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.6 }}
          className="px-4 mt-5"
        >
          <div className="rounded-2xl bg-gradient-to-br from-primary to-secondary p-5 text-white relative overflow-hidden">
            <div className="absolute top-0 right-0 w-24 h-24 bg-white/10 rounded-full -translate-y-1/2 translate-x-1/2" />
            <div className="absolute bottom-0 left-0 w-16 h-16 bg-white/10 rounded-full translate-y-1/2 -translate-x-1/2" />
            <div className="relative z-10">
              <Bird className="size-6 mb-2 opacity-80" />
              <h3 className="font-bold text-base">¿Nuevo en PalomaGest?</h3>
              <p className="text-white/80 text-xs mt-1 leading-relaxed">
                Comienza registrando tus primeras palomas y descubre todo lo que
                puedes hacer con tu palomar.
              </p>
              <Button
                size="sm"
                variant="ghost"
                className="mt-3 text-white hover:bg-white/20 rounded-lg"
                onClick={() => navigate('mi-palomar-add')}
              >
                Agregar mi primera paloma
                <Plus className="size-3 ml-1" />
              </Button>
            </div>
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}

// ============================================
// Utilidad para formatear fecha relativa
// ============================================
function formatDate(dateStr: string): string {
  try {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Ahora';
    if (diffMins < 60) return `Hace ${diffMins} min`;
    if (diffHours < 24) return `Hace ${diffHours}h`;
    if (diffDays < 7) return `Hace ${diffDays}d`;
    return date.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
  } catch {
    return '';
  }
}
