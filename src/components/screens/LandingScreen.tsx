// ============================================
// LANDING SCREEN - PalomaGest
// Página de presentación ultramoderna que precede al inicio de la app.
// Muestra la propuesta de valor completa, módulos, características
// y datos ultradetallados sobre la app.
//
// Desde aquí el usuario puede:
// - Iniciar período de prueba (trial 30 días) → va a register
// - Iniciar sesión si ya tiene cuenta (web/PWA) → va a web-login
// - Abrir en Telegram si está fuera de Telegram
//
// Diseño: glassmorphism + gradientes + animaciones Framer Motion
// consistente con el resto de la app.
// ============================================
'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
// v4.24.0: los precios de la portada se ligan a pricing.ts (fuente
// única) — es la 2ª vez que cambian y ya nadie escribe cifras a mano
import { PRO_PRICE_QUSD, PRO_PRICE_STARS, PRO_PRICE_CUP } from '@/lib/pricing';
// v4.3.6: ajuste del landing por plataforma — en las mini-apps no se
// ofrecen descargas de APK ni login de escritorio
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bird,
  Heart,
  Pill,
  Target,
  DollarSign,
  BarChart3,
  Settings,
  Key,
  Trophy,
  Sparkles,
  ShieldCheck,
  Zap,
  ArrowRight,
  CheckCircle2,
  Star,
  Bell,
  Cloud,
  Smartphone,
  Globe,
  Store,
  Crown,
  Lock,
  Clock,
  ChevronDown,
  ChevronUp,
  Download,
  // V5 Fase H (lanzamiento 5.0.0): iconos de las joyas de la V5
  Dna,
  Bot,
} from 'lucide-react';
import { useAppStore } from '@/store/app-store';
import { Button } from '@/components/ui/button';
import { APP_VERSION } from '@/lib/version';
import { detectPlatform } from '@/lib/platform';

// Plataforma real sin setState síncrono en effects (patrón del repo en
// usePlatformLayout): la plataforma no cambia durante la vida de la pestaña
const subscribeNoop = () => () => {};
function currentLandingPlatform(): 'web' | 'telegram' | 'qvapay' | 'apk' {
  const p = detectPlatform();
  const w = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  if (typeof w.Capacitor?.isNativePlatform === 'function' && w.Capacitor.isNativePlatform()) return 'apk';
  if (p === 'telegram') return 'telegram';
  if (p === 'qvapay') return 'qvapay';
  return 'web';
}

// ============================================
// URL de descarga del APK (release más reciente
// publicada en el repo público de GitHub)
// ============================================
const APK_DOWNLOAD_URL = 'https://github.com/ReidelAlcantara/PalomaGest-APK/releases/latest';

// ============================================
// Configuración de módulos para la sección de features
// ============================================
const MODULES = [
  {
    id: 1,
    name: 'Mi Palomar',
    icon: Bird,
    color: 'text-blue-500',
    bg: 'bg-blue-500/10',
    description: 'Registro completo de cada paloma con perfil permanente, genealogía (madre/padre/hijos), edad calculada automáticamente, foto, observaciones y estado (activa/inactiva).',
    features: [
      'CRUD completo con validaciones',
      'Árbol genealógico automático',
      'Restricciones de edición por edad (color +15d, sexo/rol +90d)',
      'Baja por muerte (irreversible), pérdida (recuperable), venta',
      'Historial inmutable de cada evento',
    ],
  },
  {
    id: 2,
    name: 'Reproducción',
    icon: Heart,
    color: 'text-pink-500',
    bg: 'bg-pink-500/10',
    description: 'Gestión de cruces con flujo de estados: cruce → huevos → incubación → nacimiento → completado. Soporte para palomas corredoras (foster).',
    features: [
      'Validación de sexo (macho + hembra obligatorio)',
      'Cálculo automático de eclosión (2do huevo + 17 días)',
      'Palomas corredoras para incubación ajena',
      'Registro de pichones con auto-población de fechas editables',
      'Notificaciones automáticas en cada hito',
    ],
  },
  {
    id: 3,
    name: 'Tratamientos Médicos',
    icon: Pill,
    color: 'text-rose-500',
    bg: 'bg-rose-500/10',
    description: 'Control médico individual o palomar completo, con calendario, base de conocimiento de 9 enfermedades y 11 medicamentos, y recordatorios automáticos.',
    features: [
      'Modo individual o "todo el palomar"',
      'Detección de duplicados (misma enfermedad+medicamento)',
      'Base precargada de enfermedades comunes',
      'Recordatorios diarios vía Telegram',
      'Vista calendario de tratamientos activos',
    ],
  },
  {
    id: 4,
    name: 'Capturas',
    icon: Target,
    color: 'text-purple-500',
    bg: 'bg-purple-500/10',
    description: 'Registro de palomas captadas por tus seductores, con datos completos de la paloma externa, condiciones climáticas y análisis de patrones.',
    features: [
      'Auto-creación de paloma capturada (rol=CAPTURE)',
      'Registro de condiciones climáticas',
      'Análisis por paloma captora',
      'Estadísticas de capturas por período',
    ],
  },
  {
    id: 5,
    name: 'Compra y Venta',
    icon: DollarSign,
    color: 'text-emerald-500',
    bg: 'bg-emerald-500/10',
    description: 'Finanzas del palomar: compras (gastos) y ventas (ingresos) de palomas y artículos, con balance automático y reportes.',
    features: [
      'Compra de paloma → se agrega al palomar automáticamente',
      'Venta de paloma → marca baja por venta',
      'Transacciones de artículos (comida, accesorios, etc.)',
      'Balance y resumen financiero',
    ],
  },
  {
    id: 6,
    name: 'Estadísticas',
    icon: BarChart3,
    color: 'text-cyan-500',
    bg: 'bg-cyan-500/10',
    description: 'Dashboard avanzado con KPIs, gráficos interactivos (PieChart, BarChart, AreaChart) y desgloses por sexo, rol, color, raza y más.',
    features: [
      'Distribución por sexo, rol, color y raza',
      'Tasa de éxito de reproducciones',
      'Top parejas reproductoras',
      'Snapshot mensual automático (cron job)',
      'Tabs por módulo para análisis profundo',
    ],
  },
  {
    id: 7,
    name: 'Competiciones',
    icon: Trophy,
    color: 'text-yellow-500',
    bg: 'bg-yellow-500/10',
    description: 'Competiciones globales entre todos los criadores: resultados en vivo, rankings automáticos y sistema de puntos canjeables por licencias.',
    features: [
      'Registro de competiciones locales e internacionales',
      'Seguimiento de posiciones y resultados oficiales',
      'Estadísticas avanzadas de rendimiento',
      'Clasificaciones globales y sistema de puntos',
    ],
  },
  {
    id: 8,
    name: 'Configuración',
    icon: Settings,
    color: 'text-violet-500',
    bg: 'bg-violet-500/10',
    description: 'Personalización total: perfil del palomar, listas configurables (colores, razas, enfermedades, medicamentos), export/import de datos y más.',
    features: [
      'Listas configurables por usuario (8 tipos)',
      'Modo claro/oscuro con detección automática',
      'Export/import completo en JSON',
      'Reset total con confirmación',
      'Panel admin oculto para gestión global',
    ],
  },
  {
    id: 9,
    name: 'Licencia',
    icon: Key,
    color: 'text-amber-500',
    bg: 'bg-amber-500/10',
    description: 'App gratuita con funciones y registros limitados, y plan Pro anual ilimitado: activación por QvaPay, Telegram Stars, solicitud manual o clave de regalo.',
    features: [
      'Gratis para siempre: 8 palomas, 2 reproducciones, 2 tratamientos, 2 capturas',
      'Plan Pro anual: registros ilimitados',
      'Pago con Telegram Stars o QvaPay',
      'Solicitud manual aprobada por admin',
    ],
  },
];

// ============================================
// Estadísticas destacadas (social proof / capacidad)
// v4.3.14 (P2-18, 3ª verificación externa): cifras REALES contadas del
// código (81 route handlers bajo src/app/api, 25 modelos Prisma). Antes
// «63+» y «21» — desactualizadas y potencialmente engañosas. Cada bump
// de versión debe tocar aquí (2 greps: find src/app/api -name route.ts
// | wc -l y grep -c '^model ' prisma/schema.prisma).
// ============================================
const STATS = [
  { value: '9', label: 'Módulos Completos', icon: Sparkles },
  { value: '155', label: 'Endpoints API REST', icon: Globe },
  { value: '62', label: 'Modelos de Base de Datos', icon: ShieldCheck },
  { value: '4', label: 'Canales (Web+TG+QvaPay+APK)', icon: Smartphone },
];

// ============================================
// Características técnicas destacadas
// V5 Fase H (lanzamiento 5.0.0): las cuatro joyas de la V5 abren la
// tira — genética cuantificada, copiloto IA, liga digital y plaza
// comunitaria — y detrás las clásicas de siempre.
// ============================================
const TECH_FEATURES = [
  {
    icon: Dna,
    title: 'Genética Cuantificada',
    description: 'COI de consanguinidad por algoritmo tabular de 5 generaciones, planificador de cruces que recomienda con explicación y pedigrí exportable. La genética del palomar en números, no en intuición.',
  },
  {
    icon: Bot,
    title: 'Copiloto IA en Español',
    description: 'Pregunta a tu palomar en lenguaje natural — app o bot de Telegram — y recibe respuestas con tus datos reales, más un informe semanal con tres señales accionables.',
  },
  {
    icon: Trophy,
    title: 'Liga Digital y Clubes',
    description: 'Funda tu club, invita por código, monta torneos con puntuación configurable y sigue la tabla de posiciones EN VIVO — con la compuerta de retirada sanitaria activa.',
  },
  {
    icon: Store,
    title: 'Plaza de Comunidad',
    description: 'Subastas temporales con anti-sniping, reputación entre criadores, «se busca» comunitario, insignias por hitos y el perfil público de tu palomar para presumir.',
  },
  {
    icon: Trophy,
    title: 'Competiciones Globales',
    description: 'Competiciones compartidas entre todos los criadores. Rankings automáticos de capturas por semana, mes y año. Premiación con puntos canjeables.',
  },
  {
    icon: Store,
    title: 'Mercado Común',
    description: 'Publica y compra palomas o artículos de todos los criadores. Mercado visible para toda la comunidad con fotos, precios y contacto directo.',
  },
  {
    icon: Crown,
    title: 'Sistema de Puntos',
    description: 'Acumula puntos por capturas y competiciones. 500 puntos = 1 año de licencia gratis. Rankings de palomos seductores con podio de premiación.',
  },
  {
    icon: Bell,
    title: 'Notificaciones Automáticas',
    description: 'Recordatorios diarios de tratamientos, alertas de eclosión, avisos de nacimiento. Todo vía Telegram Bot cada 15 minutos.',
  },
  {
    icon: Lock,
    title: 'Acceso Sin Contraseñas',
    description: 'Entra en la web con tu cuenta de Telegram o de Google, con tu identidad de Telegram en la mini app, o con tu cuenta QvaPay en su mini app. Sesiones revocables y verificación real de identidad: sin contraseñas que recordar.',
  },
  {
    icon: Zap,
    title: 'Diseño Aurora Synthwave',
    description: 'Paleta neón magenta/cian/violeta, glassmorphism holográfico, efectos glow. Mobile-first responsive en todas las pantallas.',
  },
];

// ============================================
// Plan de precios (v4.7.0: freemium real — Free para siempre con
// límites · Pro anual ilimitado)
// ============================================
const PRICING = [
  {
    name: 'Free',
    price: 'Gratis',
    period: 'para siempre',
    description: 'Suficiente para administrar un palomar real de tamaño amateur.',
    features: [
      '8 palomas registradas',
      '2 reproducciones · 2 tratamientos · 2 capturas',
      '2 transacciones y 2 publicaciones del mercado',
      'Dashboard, competiciones y rankings',
      'Notificaciones vía Telegram',
    ],
    cta: 'Empezar Gratis',
    highlight: false,
  },
  {
    name: 'Pro Anual',
    price: `${PRO_PRICE_QUSD} qUSD`,
    period: '1 año',
    description: 'Licencia anual con acceso completo y soporte prioritario. Paga con QvaPay o Telegram Stars.',
    features: [
      'Registros ILIMITADOS en todos los módulos',
      'Estadísticas avanzadas completas',
      'Respaldo: exporta e importa tus datos',
      'Pago instantáneo con QvaPay (saldo o tarjeta)',
      `Alternativa: Telegram Stars (${PRO_PRICE_STARS} ⭐ ≈ 1 USD)`,
      'Soporte prioritario y novedades primero',
    ],
    cta: 'Activar Pro',
    highlight: true,
  },
  {
    name: 'Manual / Gift',
    price: 'Personalizado',
    period: '1 año',
    description: `Transferencia bancaria en Cuba (${PRO_PRICE_CUP} CUP/año), efectivo o claves de regalo.`,
    features: [
      'Solicitud directa al administrador',
      'Activación con clave de 16 caracteres',
      'Misma funcionalidad que Premium',
      'Procesamiento en <24h laborables',
    ],
    cta: 'Solicitar Activación',
    highlight: false,
  },
];

// ============================================
// Preguntas frecuentes
// ============================================
const FAQ = [
  {
    q: '¿Hay aplicación para Android?',
    a: 'Sí. Puedes descargar el APK oficial de forma gratuita desde GitHub Releases e instalarlo directamente en tu teléfono (activa "Instalar apps de fuentes desconocidas" si te lo pide). Próximamente también estará disponible en Apklis. La app Android se conecta a la misma cuenta y los mismos datos que la versión web: todo queda sincronizado en la nube.',
  },
  {
    q: '¿Necesito tener Telegram para usar PalomaGest?',
    a: 'No. En la web y en la APK puedes entrar con tu cuenta de Google (Gmail) o con Telegram — tú eliges. Telegram habilita además las notificaciones automáticas y el pago con Stars. Si ya estás en la mini app de Telegram, entras directamente con tu identidad de Telegram; y en la mini app de QvaPay, con tu cuenta QvaPay.',
  },
  {
    q: '¿Cómo funciona el registro?',
    a: '1) Tocas "Crear Cuenta" o "Empezar Gratis". 2) Entras con Google o con Telegram (en la mini app de Telegram, con tu identidad de Telegram; en la de QvaPay, con tu cuenta QvaPay). 3) Se crea tu cuenta lista para usar. 4) Configuras tu palomar (colores, razas, enfermedades) en el asistente inicial. 5) Empiezas a registrar tus palomas.',
  },
  {
    q: '¿Cómo pago la licencia desde Cuba?',
    a: 'El plan Pro cuesta 4 USD al año, al cambio en cada plataforma: con QvaPay son 4 qUSD (pago instantáneo con tu saldo, desde la web o la mini app), con Telegram Stars son 200 ⭐ (≈ 4 USD). También puedes canjear una clave de regalo de 16 caracteres o solicitar la activación manual por transferencia bancaria en Cuba (1000 CUP al año): el bot te envía la tarjeta y el administrador aprueba tu comprobante.',
  },
  {
    q: '¿Qué pasa con mis datos si no renuevo la licencia Pro?',
    a: 'Nada se pierde: tu cuenta pasa automáticamente al plan Free (gratis para siempre) y todos tus registros siguen ahí — visibles y editables. Lo único que se limita es CREAR registros nuevos por encima de las cuotas del plan Free (8 palomas, 2 reproducciones, 2 tratamientos, 2 capturas...) y las funciones Pro (Estadísticas avanzadas y respaldo).',
  },
  {
    q: '¿Cómo funcionan las competiciones y rankings?',
    a: 'Las competiciones son globales: todos los criadores ven las mismas. Los rankings se calculan automáticamente desde el módulo de Capturas. El top 3 recibe puntos canjeables (1º=200pts, 2º=120pts, 3º=80pts). 500 puntos = 1 año de licencia gratis.',
  },
  {
    q: '¿Puedo vender palomas en la app?',
    a: 'Sí. El Mercado Común permite publicar palomas o artículos con foto, precio y contacto. Todos los usuarios ven las publicaciones. El vendedor marca como vendido cuando completa la transacción.',
  },
  {
    q: '¿Mis datos están seguros?',
    a: 'Sí. PostgreSQL serverless en Neon con backups automáticos. Autenticación con Google/Telegram/QvaPay verificada en el servidor (sin contraseñas débiles). Rate limiting en endpoints sensibles. Aislamiento de imágenes por usuario en Cloudinary.',
  },
];

export function LandingScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const setTipsCompleted = useAppStore((s) => s.setTipsCompleted);
  const [expandedFaq, setExpandedFaq] = useState<number | null>(0);
  const [scrolled, setScrolled] = useState(false);
  // v4.3.6: plataforma real — el landing se adapta a dónde corre:
  // en las mini-apps (Telegram/QvaPay) el login lo resuelve la
  // plataforma y descargar un APK no es aplicable.
  const platform = useSyncExternalStore(
    subscribeNoop,
    currentLandingPlatform,
    () => 'web' as const
  );
  const inMiniApp = platform === 'telegram' || platform === 'qvapay';

  // Detectar scroll para cambiar el estilo del header fijo
  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 50);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // ============================================
  // Auto-marcar landing como visto después de 5 segundos
  // Esto cubre el caso de usuarios que solo scrollean sin hacer click
  // en ningún CTA — evita que el landing reaparezca si recargan.
  // ============================================
  useEffect(() => {
    const timer = setTimeout(() => {
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('palomagest-landing-seen', 'true');
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, []);

  // ============================================
  // Marca que el landing fue visto en esta sesión del navegador.
  // Evita que el splash redirija al landing cada vez que se recarga
  // la página en la misma sesión.
  // ============================================
  const markLandingSeen = () => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('palomagest-landing-seen', 'true');
    }
  };

  // ============================================
  // Iniciar trial: marcar tipsCompleted=true y navegar a register
  // ============================================
  const handleStartTrial = () => {
    markLandingSeen();
    setTipsCompleted(true);
    navigate('register');
  };

  // ============================================
  // v4.3.13 (P1-17/P3-01, verificación externa 2026-11-24): los CTAs
  // de precios van al flujo de CADA plan — antes las tres tarjetas
  // llevaban el MISMO handler (ternario con la misma función en ambas
  // ramas) y "Activar Premium"/"Solicitar Activación" ejecutaban el
  // trial. Ahora: Premium → registro y (tras el onboarding) la
  // pantalla de licencia con pago QvaPay/Stars; Manual/Gift → registro
  // y la pantalla de licencia con la solicitud manual visible. El
  // destino de pago se marca en sessionStorage para que AppShell/LicenciaScreen
  // lo lean tras autenticar (el landing es pre-sesión).
  // ============================================
  const handlePlanCta = (planName: string) => {
    markLandingSeen();
    setTipsCompleted(true);
    try {
      if (planName === 'Premium Anual') {
        sessionStorage.setItem('landing-premium-intent', '1');
      } else if (planName === 'Manual / Gift') {
        sessionStorage.setItem('landing-manual-intent', '1');
      }
    } catch { /* sessionStorage no disponible (modo privado) — sin intención persistida */ }
    navigate('register');
  };

  // ============================================
  // Iniciar sesión (web/PWA)
  // ============================================
  const handleLogin = () => {
    markLandingSeen();
    // v4.3.6: dentro de Telegram/QvaPay el login de escritorio no
    // aplica (la mini-app ya trae la identidad) — ir al alta
    navigate(inMiniApp ? 'register' : 'desktop-login');
  };

  // ============================================
  // Saltar a la app (si ya está autenticado o quiere entrar directo)
  // ============================================
  const handleSkipToApp = () => {
    markLandingSeen();
    setTipsCompleted(true);
    navigate('dashboard');
  };

  return (
    <div className="min-h-screen bg-background relative overflow-x-hidden">
      {/* ============================================ */}
      {/* HEADER FIJO */}
      {/* ============================================ */}
      <motion.header
        initial={{ y: -100 }}
        animate={{ y: 0 }}
        className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
          scrolled
            ? 'bg-background/80 backdrop-blur-xl border-b border-border/50'
            : 'bg-transparent'
        }`}
      >
        <div className="max-w-7xl mx-auto px-5 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {/* Icono oficial de la app — el mismo que la APK Android */}
            <img src="/icons/icon-192.png" alt="PalomaGest" className="size-9 rounded-full object-cover shadow-lg shadow-primary/20 border border-white/10" draggable={false} />
            <div>
              <h1 className="text-base font-black tracking-tight uppercase leading-none">
                Paloma<span className="text-primary italic">Gest</span>
              </h1>
              <p className="text-[8px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-50 leading-none mt-0.5">
                Loft Intelligence
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleLogin}
              className="hidden sm:flex text-xs font-bold uppercase tracking-wider"
            >
              Iniciar Sesión
            </Button>
            <Button
              size="sm"
              onClick={handleStartTrial}
              className="bg-gradient-to-r from-primary to-secondary text-white text-xs font-black uppercase tracking-wider shadow-lg shadow-primary/20"
            >
              Empezar Gratis
              <ArrowRight className="size-3.5 ml-1.5" />
            </Button>
          </div>
        </div>
      </motion.header>

      {/* ============================================ */}
      {/* HERO SECTION */}
      {/* ============================================ */}
      <section className="relative pt-32 pb-20 px-5 overflow-hidden">
        {/* Fondo aurora boreal animado */}
        <div className="absolute inset-0 aurora-bg pointer-events-none" />

        {/* Partículas neón flotantes */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          {[
            { left: '5%', top: '15%', size: 8, color: 'oklch(0.65 0.29 350)', delay: 0, duration: 9 },
            { left: '92%', top: '25%', size: 10, color: 'oklch(0.78 0.18 200)', delay: 1, duration: 11 },
            { left: '15%', top: '70%', size: 6, color: 'oklch(0.55 0.25 295)', delay: 2, duration: 8 },
            { left: '85%', top: '75%', size: 9, color: 'oklch(0.82 0.20 85)', delay: 0.5, duration: 10 },
            { left: '50%', top: '5%', size: 5, color: 'oklch(0.65 0.29 350)', delay: 1.5, duration: 7 },
            { left: '95%', top: '55%', size: 7, color: 'oklch(0.78 0.18 200)', delay: 2.5, duration: 12 },
            { left: '3%', top: '45%', size: 6, color: 'oklch(0.55 0.25 295)', delay: 3, duration: 9 },
            { left: '70%', top: '10%', size: 5, color: 'oklch(0.65 0.22 160)', delay: 3.5, duration: 8 },
          ].map((p, i) => (
            <div
              key={i}
              className="absolute rounded-full float-particle"
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                background: p.color,
                boxShadow: `0 0 ${p.size * 2}px ${p.color}`,
                animationDelay: `${p.delay}s`,
                animationDuration: `${p.duration}s`,
              }}
            />
          ))}
        </div>

        {/* Background decorations coloridos */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 size-[500px] rounded-full blur-[120px] opacity-50 pointer-events-none"
          style={{ background: 'radial-gradient(circle, oklch(0.65 0.29 350 / 0.3), transparent 70%)' }} />
        <div className="absolute bottom-1/4 right-0 size-[400px] rounded-full blur-[100px] opacity-50 pointer-events-none"
          style={{ background: 'radial-gradient(circle, oklch(0.78 0.18 200 / 0.3), transparent 70%)' }} />

        <div className="relative max-w-5xl mx-auto text-center">
          {/* Logo de la app — CENTRADO y encima del badge de versión
              (v4.0.0: el usuario pidió icono arriba, diálogo debajo) */}
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring' as const, stiffness: 200, damping: 20 }}
            className="relative inline-block mb-6"
          >
            {[1, 2, 3].map((i) => (
              <motion.div
                key={i}
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: [1, 1.8, 2.5], opacity: [0.5, 0.2, 0] }}
                transition={{ duration: 3, repeat: Infinity, delay: i * 0.8, ease: 'easeOut' as const }}
                className="absolute inset-0 rounded-[2.5rem]"
                style={{
                  background: i % 2 === 0
                    ? 'oklch(0.65 0.29 350 / 0.25)'
                    : 'oklch(0.78 0.18 200 / 0.25)',
                }}
              />
            ))}
            <div className="relative size-24 rounded-[2rem] p-1 flex items-center justify-center mx-auto holo-border"
              style={{
                background: 'linear-gradient(135deg, oklch(0.65 0.29 350), oklch(0.55 0.25 295), oklch(0.78 0.18 200))',
                boxShadow: '0 0 40px -5px oklch(0.65 0.29 350 / 0.6), 0 0 80px -20px oklch(0.78 0.18 200 / 0.4)',
              }}
            >
              {/* Icono oficial de la app — el mismo que la APK Android */}
              <div className="size-full rounded-[1.8rem] overflow-hidden border border-white/20">
                <motion.div
                  animate={{ y: [0, -6, 0] }}
                  transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" as const }}
                >
                  <img src="/icons/icon-512.png" alt="PalomaGest" className="size-full object-cover" draggable={false} />
                </motion.div>
              </div>
            </div>
          </motion.div>

          {/* Badge de versión — DEBAJO del icono */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full glass-card-premium border border-primary/30 mb-8 glow-pulse neon-magenta"
          >
            <Sparkles className="size-3.5 text-neon-cyan" />
            <span className="text-[10px] font-black uppercase tracking-widest text-foreground">
              Gestión Integral de Palomares · v{APP_VERSION}
            </span>
          </motion.div>

          {/* Título principal */}
          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="text-4xl sm:text-7xl font-black tracking-[-0.04em] uppercase leading-[0.9] mb-6"
          >
            <span className="text-foreground">Gestiona tu</span>
            <br />
            <span className="text-neon-magenta italic">Palomar</span>{' '}
            <span className="text-neon-cyan">como nunca</span>
          </motion.h1>

          {/* Subtítulo — V5 (Fase H): la promesa de la plataforma del deporte */}
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 }}
            className="text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto mb-10 leading-relaxed"
          >
            La plataforma del deporte colombofilo: genética cuantificada (COI y planificador de cruces), salud con
            período de retirada, temporadas con ranking de velocidad, clubes con tabla en vivo, plaza de subastas
            y un copiloto IA que responde con tus datos reales. Offline real, en español, con pagos locales.
          </motion.p>

          {/* CTAs */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.7 }}
            className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-4"
          >
            <Button
              onClick={handleStartTrial}
              size="lg"
              className="w-full sm:w-auto h-14 px-8 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-widest text-sm shadow-2xl shadow-primary/30 group"
            >
              <Sparkles className="size-4 mr-2 group-hover:rotate-12 transition-transform" />
              Empezar Gratis
              <ArrowRight className="size-4 ml-2 group-hover:translate-x-1 transition-transform" />
            </Button>
            <Button
              onClick={handleLogin}
              size="lg"
              variant="outline"
              className="w-full sm:w-auto h-14 px-8 rounded-2xl font-bold uppercase tracking-widest text-sm border-2"
            >
              Ya tengo cuenta
            </Button>
            {/* Descarga directa del APK para Android (solo web — en
                las mini-apps no es aplicable) */}
            {!inMiniApp && (
            <a
              href={APK_DOWNLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto"
            >
              <Button
                size="lg"
                variant="outline"
                className="w-full sm:w-auto h-14 px-8 rounded-2xl font-bold uppercase tracking-widest text-sm border-2 border-secondary/50 text-secondary hover:bg-secondary/10 hover:text-secondary group"
              >
                <Download className="size-4 mr-2 group-hover:translate-y-0.5 transition-transform" />
                Descargar APK
              </Button>
            </a>
            )}
          </motion.div>

          {/* v4.0.0: métodos de creación de cuenta — el flujo nuevo
              (cuenta primero con correo/Google/Telegram, palomar después) */}
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.8 }}
            className="text-[10px] font-black uppercase tracking-[0.25em] text-muted-foreground mb-8"
          >
            Crea tu cuenta con Telegram o Google · luego configuras tu palomar
          </motion.p>

          {/* Trust signals */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.9 }}
            className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground"
          >
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5 text-success" />
              Sin tarjeta de crédito
            </span>
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5 text-success" />
              Datos en la nube
            </span>
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5 text-success" />
              Cancela cuando quieras
            </span>
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5 text-success" />
              App Android gratis
            </span>
          </motion.div>
        </div>
      </section>

      {/* ============================================ */}
      {/* STATS SECTION */}
      {/* ============================================ */}
      <section className="py-12 sm:py-16 px-5 border-y border-border/50 bg-muted/20">
        <div className="max-w-7xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6">
          {STATS.map((stat, i) => (
            <motion.div
              key={stat.label}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.1 }}
              className="text-center"
            >
              <div className="inline-flex items-center justify-center size-12 rounded-2xl bg-primary/10 mb-3">
                <stat.icon className="size-6 text-primary" />
              </div>
              <div className="text-4xl font-black tracking-tighter mb-1">{stat.value}</div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                {stat.label}
              </div>
            </motion.div>
          ))}
        </div>
      </section>

      {/* ============================================ */}
      {/* MODULES SECTION */}
      {/* ============================================ */}
      <section className="py-14 sm:py-20 px-5">
        <div className="max-w-7xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-16"
          >
            <h2 className="text-3xl sm:text-5xl font-black tracking-tight uppercase mb-4">
              9 Módulos,{' '}
              <span className="text-primary italic">Una Solución</span>
            </h2>
            <p className="text-sm text-muted-foreground max-w-2xl mx-auto leading-relaxed">
              Cada aspecto de la crianza de palomas, cubierto con profundidad y detalle.
              Desde el registro de una cría hasta el análisis estadístico anual.
            </p>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {MODULES.map((module, i) => (
              <motion.div
                key={module.id}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: (i % 3) * 0.1 }}
                className="glass-card p-6 rounded-3xl border border-border/50 hover:border-primary/30 transition-all group"
              >
                <div className="flex items-start gap-4 mb-4">
                  <div className={`size-12 rounded-2xl ${module.bg} flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform`}>
                    <module.icon className={`size-6 ${module.color}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50">
                        Módulo {module.id}
                      </span>
                    </div>
                    <h3 className="text-lg font-black uppercase tracking-tight leading-none">
                      {module.name}
                    </h3>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed mb-4">
                  {module.description}
                </p>
                <ul className="space-y-1.5">
                  {module.features.map((feature, fi) => (
                    <li key={fi} className="flex items-start gap-2 text-[11px] text-foreground/80">
                      <CheckCircle2 className="size-3 text-success shrink-0 mt-0.5" />
                      <span className="leading-snug">{feature}</span>
                    </li>
                  ))}
                </ul>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ============================================ */}
      {/* TECH FEATURES SECTION */}
      {/* ============================================ */}
      <section className="py-14 sm:py-20 px-5 bg-muted/20 border-y border-border/50">
        <div className="max-w-7xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-16"
          >
            <h2 className="text-3xl sm:text-5xl font-black tracking-tight uppercase mb-4">
              Tecnología{' '}
              <span className="text-primary italic">de Punta</span>
            </h2>
            <p className="text-sm text-muted-foreground max-w-2xl mx-auto leading-relaxed">
              Construido con el stack más moderno: Next.js 16, React 19, TypeScript,
              Prisma, PostgreSQL serverless y PWA con Service Worker.
            </p>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {TECH_FEATURES.map((feature, i) => (
              <motion.div
                key={feature.title}
                initial={{ opacity: 0, scale: 0.95 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: true }}
                transition={{ delay: (i % 3) * 0.1 }}
                className="p-6 rounded-3xl bg-background border border-border/50 hover:border-primary/30 transition-all"
              >
                <div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center mb-4">
                  <feature.icon className="size-5 text-primary" />
                </div>
                <h3 className="text-sm font-black uppercase tracking-tight mb-2">{feature.title}</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">{feature.description}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ============================================ */}
      {/* PRICING SECTION */}
      {/* ============================================ */}
      <section className="py-14 sm:py-20 px-5">
        <div className="max-w-7xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-16"
          >
            <h2 className="text-3xl sm:text-5xl font-black tracking-tight uppercase mb-4">
              Planes{' '}
              <span className="text-primary italic">Simples</span>
            </h2>
            <p className="text-sm text-muted-foreground max-w-2xl mx-auto leading-relaxed">
              Empieza gratis hoy. Sin compromisos. Cuando tu palomar crezca,
              elige el método de activación que más te convenga.
            </p>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {PRICING.map((plan, i) => (
              <motion.div
                key={plan.name}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className={`relative p-8 rounded-[2rem] border-2 transition-all ${
                  plan.highlight
                    ? 'border-primary bg-gradient-to-b from-primary/5 to-transparent shadow-2xl shadow-primary/10 scale-105'
                    : 'border-border/50 glass-card'
                }`}
              >
                {plan.highlight && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-gradient-to-r from-primary to-secondary text-white text-[9px] font-black uppercase tracking-widest shadow-lg">
                    ⭐ Recomendado
                  </div>
                )}
                <div className="text-center mb-6">
                  <h3 className="text-sm font-black uppercase tracking-widest text-muted-foreground mb-2">
                    {plan.name}
                  </h3>
                  <div className="text-4xl font-black tracking-tighter mb-1">{plan.price}</div>
                  <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                    {plan.period}
                  </div>
                </div>
                <p className="text-xs text-muted-foreground text-center mb-6 leading-relaxed">
                  {plan.description}
                </p>
                <ul className="space-y-2 mb-8">
                  {plan.features.map((feature, fi) => (
                    <li key={fi} className="flex items-start gap-2 text-xs">
                      <CheckCircle2 className="size-4 text-success shrink-0 mt-0.5" />
                      <span className="leading-snug">{feature}</span>
                    </li>
                  ))}
                </ul>
                <Button
                  // v4.3.13 (P1-17/P3-01): Trial → trial; Premium/Manual
                  // → su propio flujo (registro con intención de pago o
                  // de solicitud manual — antes las tres ramas eran el
                  // mismo handleStartTrial)
                  onClick={plan.name === 'Trial' ? handleStartTrial : () => handlePlanCta(plan.name)}
                  className={`w-full h-12 rounded-2xl font-black uppercase tracking-widest text-xs ${
                    plan.highlight
                      ? 'bg-gradient-to-r from-primary to-secondary text-white shadow-lg shadow-primary/20'
                      : 'bg-background border-2 border-border'
                  }`}
                >
                  {plan.cta}
                </Button>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ============================================ */}
      {/* FAQ SECTION */}
      {/* ============================================ */}
      <section className="py-14 sm:py-20 px-5 bg-muted/20 border-y border-border/50">
        <div className="max-w-4xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-12"
          >
            <h2 className="text-3xl sm:text-5xl font-black tracking-tight uppercase mb-4">
              Preguntas{' '}
              <span className="text-primary italic">Frecuentes</span>
            </h2>
          </motion.div>

          <div className="space-y-3">
            {FAQ.map((item, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.05 }}
                className="glass-card rounded-2xl border border-border/50 overflow-hidden"
              >
                <button
                  onClick={() => setExpandedFaq(expandedFaq === i ? null : i)}
                  className="w-full p-5 flex items-center justify-between text-left hover:bg-primary/5 transition-colors"
                >
                  <span className="text-sm font-bold pr-4">{item.q}</span>
                  <ChevronDown
                    className={`size-5 shrink-0 text-muted-foreground transition-transform ${
                      expandedFaq === i ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                <AnimatePresence>
                  {expandedFaq === i && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden"
                    >
                      <p className="px-5 pb-5 text-xs text-muted-foreground leading-relaxed">
                        {item.a}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ============================================ */}
      {/* FINAL CTA SECTION */}
      {/* ============================================ */}
      <section className="py-16 sm:py-24 px-5 relative overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 size-[600px] bg-primary/10 rounded-full blur-[120px] pointer-events-none" />

        <div className="relative max-w-3xl mx-auto text-center">
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}
            className="inline-flex items-center justify-center size-20 rounded-[2rem] bg-gradient-to-br from-primary to-secondary p-1 shadow-2xl shadow-primary/30 mb-8 mx-auto"
          >
            {/* Icono oficial de la app — el mismo que la APK Android */}
            <img src="/icons/icon-512.png" alt="PalomaGest" className="size-full rounded-[1.8rem] object-cover border border-white/20" draggable={false} />
          </motion.div>

          <motion.h2
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-4xl sm:text-6xl font-black tracking-tight uppercase leading-none mb-6"
          >
            Tu palomar
            <br />
            <span className="text-primary italic">te está esperando</span>
          </motion.h2>

          <motion.p
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-base text-muted-foreground max-w-xl mx-auto mb-10 leading-relaxed"
          >
            Únete a la nueva generación de criadores que gestionan su palomar con
            tecnología de punta. Gratis para empezar, sin compromisos.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="flex flex-col sm:flex-row items-center justify-center gap-3"
          >
            <Button
              onClick={handleStartTrial}
              size="lg"
              className="w-full sm:w-auto h-14 px-10 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-widest text-sm shadow-2xl shadow-primary/30 group"
            >
              <Sparkles className="size-4 mr-2 group-hover:rotate-12 transition-transform" />
              Comenzar Ahora
            </Button>
            <Button
              onClick={handleSkipToApp}
              size="lg"
              variant="ghost"
              className="w-full sm:w-auto h-14 px-6 text-xs font-bold uppercase tracking-widest text-muted-foreground"
            >
              Saltar intro
            </Button>
          </motion.div>
        </div>
      </section>

      {/* ============================================ */}
      {/* FOOTER */}
      {/* ============================================ */}
      <footer className="py-12 px-5 border-t border-border/50">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-2.5">
              <div className="size-8 rounded-lg bg-gradient-to-br from-primary to-secondary flex items-center justify-center">
                <Bird className="size-4 text-white" strokeWidth={1.5} />
              </div>
              <div>
                <h3 className="text-sm font-black tracking-tight uppercase leading-none">
                  Paloma<span className="text-primary italic">Gest</span>
                </h3>
                <p className="text-[8px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-50 leading-none mt-0.5">
                  Loft Intelligence
                </p>
              </div>
            </div>
            <div className="flex items-center gap-4 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="size-3" />
                Cifrado en Tránsito (TLS)
              </span>
              <span className="flex items-center gap-1.5">
                <Globe className="size-3" />
                Web · PWA · APK · Telegram · QvaPay
              </span>
            </div>
          </div>
          {/* Enlaces rápidos: descarga del APK para Android */}
          <div className="flex flex-wrap items-center justify-center gap-3 mb-2">
            <a
              href={APK_DOWNLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl border-2 border-secondary/40 text-secondary text-[10px] font-black uppercase tracking-widest hover:bg-secondary/10 transition-colors"
            >
              <Download className="size-3.5" />
              Descargar app Android (APK)
            </a>
          </div>
          <div className="pt-6 border-t border-border/50 text-center">
            <p className="text-[9px] font-bold uppercase tracking-[0.3em] text-muted-foreground opacity-40">
              v{APP_VERSION} · Web + PWA + APK + Telegram + QvaPay · Architected in Cuba by Reidell Alcantara Castellanos
            </p>
            <p className="text-[8px] font-bold uppercase tracking-[0.2em] text-muted-foreground opacity-30 mt-2">
              © 2025 PalomaGest · Todos los derechos reservados · Licencia Privada
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
