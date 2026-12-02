// ============================================
// LICENCIA "STATIFY PRIME" - PalomaGest
// Gestión de suscripciones y acceso premium.
// ============================================
'use client';

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Key,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  Smartphone,
  Info,
  Star,
  Send,
  Zap,
  Gift,
  AlertCircle,
  ChevronRight,
  Sparkles,
  Crown,
  Lock,
  Wallet,
  ExternalLink,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import { useAppStore } from '@/store/app-store';
import { apiFetch } from '@/lib/api';
import { isTelegram, isQvaPay } from '@/lib/platform';
import { haptic } from '@/lib/haptics';
import { qvapayPaymentErrorMessage } from '@/lib/qvapay-client';
// v4.24.0: los precios se ligan a pricing.ts (fuente única)
import { PRO_PRICE_QUSD, PRO_PRICE_USD, PRO_PRICE_STARS } from '@/lib/pricing';

export function LicenciaScreen() {
  const { isPremium, licenseActivatedAt, licenseExpiresAt, hasPendingRequest, setLicenseStatus, userData, plan, planLimits, planUsage } = useAppStore();
  
  const [method, setMethod] = useState<'qvapay' | 'stars' | 'manual' | 'gift' | null>(null);
  // v4.5.0 (flujo manual end-to-end): instrucciones del pago manual
  // que devuelve /api/license/request — código de solicitud, si el bot
  // ya entregó la tarjeta por Telegram y si hay canal de contacto.
  // Se persiste en localStorage para sobrevivir a la navegación
  // mientras la solicitud siga pendiente.
  const [manualFlow, setManualFlow] = useState<{
    requestCode: string | null;
    priceCup: number | null;
    sentByBot: boolean;
    hasTelegramChannel: boolean;
  } | null>(null);
  // v4.3.13 (P1-17/P3-01): intención llegada del landing — el CTA
  // "Activar Premium" preselecciona el pago QvaPay y "Solicitar
  // Activación" abre la solicitud manual. Se lee como valor inicial
  // del estado (ajuste durante el render, patrón de React para estado
  // derivado — sin effect; y se consume UNA vez: el getItem + removeItem
  // del mismo instante).
  useState((): void => {
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (sessionStorage.getItem('landing-premium-intent') === '1') {
          sessionStorage.removeItem('landing-premium-intent');
          setMethod('qvapay');
        } else if (sessionStorage.getItem('landing-manual-intent') === '1') {
          sessionStorage.removeItem('landing-manual-intent');
          setMethod('manual');
        }
      }
    } catch { /* sessionStorage no disponible — sin intención */ }
  });
  const [giftKey, setGiftKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(true);

  // --- Pago QvaPay (F4) ---
  // qpInvoice: factura en curso { uuid, url }; qpWaiting: esperando
  // confirmación (mini-app tras payInvoice / web tras abrir qvapay.com)
  const [qpInvoice, setQpInvoice] = useState<{ uuid: string; url: string } | null>(null);
  const [qpWaiting, setQpWaiting] = useState(false);
  const qpPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const qpFocusRef = useRef<(() => void) | null>(null);
  const qpInFlight = useRef(false);

  // --- Sync Status ---
  // v4.5.0: el mismo flujo carga/limpia las instrucciones del pago
  // manual persistidas (setState siempre tras await — patrón del
  // proyecto, sin renders en cascada síncronos).
  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const res = await apiFetch('/api/license/status');
        if (res.ok) {
          const data = await res.json();
          setLicenseStatus(
            data.isPremium,
            data.license?.activatedAt || null,
            data.license?.expiresAt || null,
            !!data.pendingRequest,
            {
              plan: data.plan === 'pro' ? 'pro' : 'free',
              limits: data.limits ?? null,
              usage: data.usage ?? null,
            }
          );
          if (data.pendingRequest) {
            // Solicitud pendiente: recuperar el código/estado del pago
            // manual para la tarjeta de pasos (sobrevive navegación).
            try {
              const raw = localStorage.getItem('palomagest-manual-flow');
              if (raw) setManualFlow(JSON.parse(raw));
            } catch { /* sin instrucciones persistidas */ }
          } else {
            // Solicitud procesada (aprobada/rechazada): limpiar.
            try { localStorage.removeItem('palomagest-manual-flow'); } catch { /* best-effort */ }
            setManualFlow(null);
          }
        }
      } finally { setCheckingStatus(false); }
    };
    fetchStatus();
  }, [setLicenseStatus]);

  // --- Pago QvaPay (F4): handlers + polling de confirmación ---
  // La licencia SOLO la activa el servidor (webhook firmado o
  // consulta a QvaPay en /status); esta UI solo refleja el estado.

  const stopQpPolling = () => {
    if (qpPollRef.current) {
      clearInterval(qpPollRef.current);
      qpPollRef.current = null;
    }
    if (qpFocusRef.current) {
      window.removeEventListener('focus', qpFocusRef.current);
      qpFocusRef.current = null;
    }
  };

  const applyQvaPayActivation = (expiresAt: string | null) => {
    haptic.success();
    toast.success('¡Licencia Pro activada! 🎉');
    setLicenseStatus(true, new Date().toISOString(), expiresAt, false);
    stopQpPolling();
    setMethod(null);
    setQpInvoice(null);
    setQpWaiting(false);
  };

  const checkQvaPayStatus = async (uuid: string) => {
    if (qpInFlight.current) return; // no solapar comprobaciones
    qpInFlight.current = true;
    try {
      const res = await apiFetch(`/api/license/qvapay-payment/status?uuid=${encodeURIComponent(uuid)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.status === 'activated') {
          applyQvaPayActivation(data.expiresAt || null);
          return;
        }
        if (data.status === 'cancelled' || data.status === 'rejected') {
          haptic.error();
          toast.error('El pago no se completó. Inténtalo de nuevo.');
          stopQpPolling();
          setQpInvoice(null);
          setQpWaiting(false);
        }
        // 'pending' | 'unknown': seguir esperando el siguiente tick
      }
    } catch {
      // red caída: el siguiente tick reintenta
    } finally {
      qpInFlight.current = false;
    }
  };

  const startQpPolling = (uuid: string) => {
    stopQpPolling();
    const tick = () => { void checkQvaPayStatus(uuid); };
    qpPollRef.current = setInterval(tick, 4000);
    // Al volver a esta pestaña/ventana (terminó de pagar en QvaPay),
    // comprobar inmediatamente en vez de esperar al siguiente tick
    const onFocus = () => { void checkQvaPayStatus(uuid); };
    window.addEventListener('focus', onFocus);
    qpFocusRef.current = onFocus;
    tick(); // primera comprobación ya (el webhook puede haber llegado)
  };

  // Limpiar interval y listener al desmontar la pantalla
  useEffect(() => {
    return () => {
      if (qpPollRef.current) clearInterval(qpPollRef.current);
      if (qpFocusRef.current) window.removeEventListener('focus', qpFocusRef.current);
    };
  }, []);

  const handleQvaPayPayment = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/license/qvapay-payment', { method: 'POST' });
      const data = await res.json();

      if (!res.ok || !data.transactionUuid) {
        toast.error(data.error || 'No se pudo iniciar el pago.');
        return;
      }

      const { transactionUuid, paymentUrl } = data as { transactionUuid: string; paymentUrl: string };
      setQpInvoice({ uuid: transactionUuid, url: paymentUrl });
      setQpWaiting(true);

      const Q = typeof window !== 'undefined' ? window.QvaPay : undefined;
      if (isQvaPay() && Q?.payments) {
        // MINI-APP: hoja de pago nativa (doc /docs/miniapps/payments).
        // payInvoice resuelve {status:'paid'} o rechaza con un code.
        try {
          const result = await Q.payments.payInvoice(transactionUuid);
          if (result.status === 'paid') {
            haptic.success();
            toast.success('¡Gracias! Confirmando tu pago…');
          }
          // Tanto si resolvió 'paid' como cualquier otro caso: el
          // servidor manda — polling hasta que la licencia aparezca
          startQpPolling(transactionUuid);
        } catch (err) {
          const msg = qvapayPaymentErrorMessage(err);
          if (msg) {
            haptic.error();
            toast.error(msg);
          }
          // USER_CANCELLED (msg null): silencio — volver a intentar
          setQpWaiting(false);
          setQpInvoice(null);
        }
      } else {
        // WEB / APK / TELEGRAM: pagar en qvapay.com (pestaña nueva) y
        // vigilar aquí el estado (webhook → BD → /status)
        const win = window.open(paymentUrl, '_blank', 'noopener');
        if (!win) {
          toast.info('Tu navegador bloqueó la ventana. Abre el pago desde el enlace de abajo.');
        } else {
          toast.info('Completa el pago en la ventana de QvaPay. Al volver, comprobamos aquí.');
        }
        startQpPolling(transactionUuid);
      }
    } catch {
      toast.error('Error de conexión. Verifica tu Internet.');
    } finally {
      setLoading(false);
    }
  };

  // --- Handlers ---
  const handleStarsPayment = async () => {
    // El pago con Stars funciona tanto dentro de Telegram como fuera
    // (fuera de Telegram, se abre en el navegador el invoice link)
    setLoading(true);
    try {
      const res = await apiFetch('/api/license/stars-payment', {
        method: 'POST',
      });
      const data = await res.json();

      if (res.ok && data.invoiceUrl) {
        // Dentro de Telegram: usar openInvoice para UX nativa
        // Fuera de Telegram: abrir en nueva pestaña
        const tg = typeof window !== 'undefined' ? window.Telegram?.WebApp : null;
        if (tg && typeof (tg as any).openInvoice === 'function' && isTelegram()) {
          (tg as any).openInvoice(data.invoiceUrl, (status: string) => {
            if (status === 'paid') {
              toast.success('¡Pago exitoso! Activando licencia...');
              // El webhook ya activó la licencia; refrescamos estado
              setTimeout(() => window.location.reload(), 1500);
            } else if (status === 'failed') {
              toast.error('El pago falló. Intenta nuevamente.');
            }
            // 'pending' = el usuario cerró sin pagar, no hacer nada
          });
        } else {
          // Fuera de Telegram: abrir en nueva pestaña
          window.open(data.invoiceUrl, '_blank');
          toast.info('Te redirigimos a Telegram para completar el pago.');
        }
      } else {
        toast.error(data.error || 'Error al iniciar el pago.');
      }
    } catch {
      toast.error('Error de conexión. Verifica tu Internet.');
    } finally {
      setLoading(false);
    }
  };

  const handleManualRequest = async () => {
    if (!userData) return;
    setLoading(true);
    try {
      const res = await apiFetch('/api/license/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'MANUAL', notes: 'Solicitud manual Statify' }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        toast.success('Solicitud enviada');
        // v4.5.0: guardar las instrucciones del pago manual (código,
        // entrega de la tarjeta por el bot) para la tarjeta de pasos.
        if (data?.manualFlow) {
          setManualFlow(data.manualFlow);
          try {
            localStorage.setItem(
              'palomagest-manual-flow',
              JSON.stringify(data.manualFlow)
            );
          } catch { /* localStorage bloqueado: la tarjeta vive en esta sesión */ }
        }
        // Actualizar estado en lugar de recargar la página
        setLicenseStatus(
          isPremium,
          licenseActivatedAt,
          licenseExpiresAt,
          true, // hasPendingRequest = true tras enviar
          { plan: isPremium ? 'pro' : 'free', limits: planLimits, usage: planUsage }
        );
      } else {
        const data = await res.json();
        toast.error(data.error || 'Error al enviar la solicitud');
      }
    } catch {
      toast.error('Error de conexión. Verifica tu Internet.');
    } finally {
      setLoading(false);
    }
  };

  const handleGiftActivation = async () => {
    const clean = giftKey.replace(/-/g, '').toUpperCase();
    if (clean.length < 16) return;
    setLoading(true);
    try {
      const res = await apiFetch('/api/license/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: clean }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        toast.success(data?.message || '¡Activación Exitosa! 🎉');
        // v4.3.3 (P2-01 del informe): usar la expiración REAL que
        // responde el servidor (data.license.expiresAt). Antes se
        // asumía siempre "ahora + 1 año": una clave de renovación
        // (hereda el saldo vencido), un regalo de otra duración o una
        // re-validación mostraban la fecha equivocada hasta el próximo
        // refresco de /api/license/status.
        setLicenseStatus(
          true, // isPremium = true
          new Date().toISOString(),
          data?.license?.expiresAt ?? null,
          false, // hasPendingRequest = false
          { plan: 'pro' as const, limits: null, usage: null }
        );
        setGiftKey('');
      } else {
        const data = await res.json();
        toast.error(data.error || 'Clave inválida');
      }
    } catch {
      toast.error('Error de conexión. Verifica tu Internet.');
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return 'N/A';
    return new Date(dateStr).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

// Métodos de activación (F4): QvaPay primero en todas las plataformas.
  // Stars no se ofrece dentro de la mini-app QvaPay (requiere Telegram);
  // en la mini-app de Telegram SIGUE vigente como pago nativo del canal
  // (F6, plan v1.1: el canal se mantiene; QvaPay convive, no reemplaza).
  const paymentMethods = [
    { id: 'stars', label: 'Estrellas Telegram', desc: 'Activación instantánea mediante micro-pagos.', icon: Star, color: 'text-amber-500', bg: 'bg-amber-500/10', hideInQvaPay: true },
    { id: 'qvapay', label: 'QvaPay', desc: `${PRO_PRICE_QUSD} qUSD al año (≈ ${PRO_PRICE_USD} USD) · pago instantáneo.`, icon: Wallet, color: 'text-[#5547d8]', bg: 'bg-[#5547d8]/10' },
    { id: 'manual', label: 'Solicitud Directa', desc: 'Transferencia bancaria en CUP — solo Cuba (Admin).', icon: Send, color: 'text-primary', bg: 'bg-primary/10' },
    { id: 'gift', label: 'Clave de Regalo', desc: 'Canjea un código de 16 caracteres.', icon: Gift, color: 'text-violet-500', bg: 'bg-violet-500/10' },
  ].filter((m) => !(m.hideInQvaPay && isQvaPay()));

  if (checkingStatus) {
    return (
      <div className="fixed inset-0 bg-background flex flex-col items-center justify-center gap-4">
        <div className="size-10 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
        <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Validando Credenciales...</span>
      </div>
    );
  }

  return (
    <div className="min-h-screen relative pb-32">
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      {/* Header Statify */}
      <div className="px-5 pt-8 pb-4 flex items-center justify-between">
         <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center">
               <Key className="size-5 text-primary" />
            </div>
            <div>
               <h1 className="text-xl font-black uppercase tracking-tighter">Suscripción</h1>
               <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Gestión de Licencias</p>
            </div>
         </div>
         {isPremium && <div className="animate-bounce"><Crown className="size-6 text-amber-500 fill-amber-500" /></div>}
      </div>

      <div className="px-5 mt-6 space-y-6">
        {/* Banner de Estado Premium */}
        <motion.div 
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
          className={`relative p-8 rounded-[2.5rem] overflow-hidden border border-white/10 shadow-2xl ${
            isPremium ? 'bg-gradient-to-br from-success/20 to-success/5' : 'bg-gradient-to-br from-primary/15 to-primary/5'
          }`}
        >
           {/* Background Effect */}
           <div className={`absolute top-0 right-0 size-40 blur-[80px] opacity-30 ${isPremium ? 'bg-success' : 'bg-primary'}`} />
           
           <div className="relative z-10 flex flex-col items-center text-center">
              <div className={`size-20 rounded-3xl flex items-center justify-center mb-6 shadow-xl ${
                isPremium ? 'bg-success text-white' : 'bg-primary text-white'
              }`}>
                 {isPremium ? <ShieldCheck className="size-10" /> : <Lock className="size-10" />}
              </div>
              
              <h2 className="text-2xl font-black tracking-tight uppercase leading-none">
                {isPremium ? 'Nivel Pro' : 'Plan Free'}
              </h2>

              <div className="flex items-center gap-2 mt-4">
                 {licenseExpiresAt && isPremium && (
                   <div className="px-3 py-1 bg-success/20 border border-success/30 rounded-full flex items-center gap-1.5">
                      <Zap className="size-3 text-success animate-pulse" />
                      <span className="text-[9px] font-black text-success uppercase">Activación Full</span>
                   </div>
                 )}
                 {!isPremium && !hasPendingRequest && (
                    <div className="px-3 py-1 bg-primary/20 border border-primary/30 rounded-full flex items-center gap-1.5">
                       <Lock className="size-3 text-primary" />
                       <span className="text-[9px] font-black text-primary uppercase tracking-widest">Gratis · Registros Limitados</span>
                    </div>
                 )}
                 {hasPendingRequest && !isPremium && (
                    <div className="px-3 py-1 bg-amber-500/20 border border-amber-500/30 rounded-full flex items-center gap-1.5">
                       <Clock className="size-3 text-amber-500 animate-pulse" />
                       <span className="text-[9px] font-black text-amber-500 uppercase">En Verificación</span>
                    </div>
                 )}
              </div>

              <Separator className="my-6 bg-white/5" />

              <div className="w-full grid grid-cols-2 gap-4">
                 <div className="text-left space-y-1">
                    <p className="text-[8px] font-black uppercase text-muted-foreground tracking-widest leading-none">{isPremium ? 'Vence' : 'Plan'}</p>
                    <p className="text-xs font-black">{isPremium ? formatDate(licenseExpiresAt!) : 'Gratis para siempre'}</p>
                 </div>
                 <div className="text-right space-y-1">
                    <p className="text-[8px] font-black uppercase text-muted-foreground tracking-widest leading-none">Estado ID</p>
                    <p className="text-xs font-black uppercase tracking-tighter truncate">{userData?.username || 'Desconocido'}</p>
                 </div>
              </div>
           </div>
        </motion.div>

        {/* v4.5.0: Siguientes pasos del pago manual mientras la
            solicitud está pendiente — código, estado de la tarjeta
            bancaria que envió el bot y recordatorio de la captura. */}
        {hasPendingRequest && !isPremium && manualFlow && (
          <motion.div
            initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
            className="glass-card p-6 rounded-[2rem] space-y-5"
          >
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center">
                <Send className="size-5 text-primary" />
              </div>
              <div>
                <h3 className="text-sm font-black uppercase tracking-tight">Pago Manual — Siguientes Pasos</h3>
                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Solicitud en verificación</p>
              </div>
            </div>

            {manualFlow.requestCode && (
              <div className="p-4 rounded-2xl bg-primary/5 border border-primary/10 text-center">
                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50 mb-1">Tu código de solicitud</p>
                <p className="text-xl font-black font-mono tracking-[0.2em]">{manualFlow.requestCode}</p>
                <p className="text-[9px] font-bold text-muted-foreground mt-1 opacity-60">Menciónalo si escribes al administrador</p>
              </div>
            )}

            <ol className="space-y-3">
              <li className="flex items-start gap-3">
                <span className="size-6 shrink-0 rounded-full bg-primary/10 flex items-center justify-center text-[10px] font-black text-primary">1</span>
                <p className="text-[11px] font-bold text-foreground/80 leading-snug">
                  {manualFlow.sentByBot
                    ? 'El bot te envió los datos de la tarjeta bancaria al chat de Telegram. Realiza la transferencia del importe.'
                    : manualFlow.hasTelegramChannel
                      ? 'Abre el chat del bot en Telegram: ahí tienes los datos de la tarjeta bancaria para la transferencia.'
                      : 'El administrador te enviará los datos de la tarjeta para la transferencia.'}
                  {manualFlow.priceCup ? ` (${manualFlow.priceCup.toLocaleString('es-ES')} CUP · 1 año)` : ''}
                </p>
              </li>
              <li className="flex items-start gap-3">
                <span className="size-6 shrink-0 rounded-full bg-primary/10 flex items-center justify-center text-[10px] font-black text-primary">2</span>
                <p className="text-[11px] font-bold text-foreground/80 leading-snug">Envía la captura de pantalla del comprobante de pago a ese mismo bot.</p>
              </li>
              <li className="flex items-start gap-3">
                <span className="size-6 shrink-0 rounded-full bg-primary/10 flex items-center justify-center text-[10px] font-black text-primary">3</span>
                <p className="text-[11px] font-bold text-foreground/80 leading-snug">El administrador revisa el comprobante y activa tu licencia de 1 año. Te avisaremos por el bot.</p>
              </li>
            </ol>
          </motion.div>
        )}

        {/* v4.7.0: uso del plan Free — barras por entidad contra los
            límites. Con Pro no se muestra (sin límites). */}
        {!isPremium && planLimits && planUsage && (
          <motion.div
            initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
            className="glass-card p-6 rounded-[2rem] space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black uppercase tracking-tight">Tu Plan Free</h3>
                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Uso de tus registros</p>
              </div>
              <div className="px-3 py-1 bg-primary/10 border border-primary/20 rounded-full">
                <span className="text-[9px] font-black text-primary uppercase">Pro = Ilimitado</span>
              </div>
            </div>
            <div className="space-y-3">
              {([
                ['pigeon', 'Palomas'],
                ['breeding', 'Reproducciones'],
                ['treatment', 'Tratamientos'],
                ['capture', 'Capturas'],
                ['transaction', 'Compra-Venta'],
                ['marketListing', 'Mercado'],
              ] as const).map(([key, label]) => {
                const limit = planLimits[key] ?? 0;
                const used = planUsage[key] ?? 0;
                const pct = Math.min(100, limit > 0 ? Math.round((used / limit) * 100) : 0);
                const full = used >= limit;
                return (
                  <div key={key} className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-foreground/80">{label}</span>
                      <span className={`text-[10px] font-black ${full ? 'text-amber-500' : 'text-muted-foreground'}`}>
                        {used}/{limit}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-muted/40 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${full ? 'bg-amber-500' : 'bg-gradient-to-r from-primary to-secondary'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-[9px] font-bold text-muted-foreground leading-relaxed">
              Editar y borrar es siempre libre. Pro añade registros ilimitados, Estadísticas avanzadas y respaldo de datos.
            </p>
          </motion.div>
        )}

        {/* Action Methods Loop */}
        {/* v4.7.0: los métodos se muestran con el plan Free (la
            renovación/activación siempre visible; con Pro activo no
            hace falta). Pagar activa los 365 días desde el momento
            del pago (webhook F4). */}
        {!isPremium && !hasPendingRequest && (
           <div className="space-y-4">
              <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground opacity-50 ml-2">Métodos de Activación</h3>
              <div className="grid grid-cols-1 gap-2.5">
                 {paymentMethods.map(m => (
                   <motion.button
                     key={m.id}
                     whileTap={{ scale: 0.98 }}
                     onClick={() => setMethod(m.id as any)}
                     className={`p-5 rounded-[2rem] border-2 flex items-center gap-4 transition-all ${
                       method === m.id ? 'border-primary bg-primary/5' : 'glass-card border-transparent'
                     }`}
                   >
                      <div className={`size-12 rounded-2xl ${m.bg} flex items-center justify-center shrink-0`}>
                         <m.icon size={22} className={m.color} />
                      </div>
                      <div className="flex-1 text-left">
                         <h4 className="text-sm font-black uppercase tracking-tight leading-none mb-1">{m.label}</h4>
                         <p className="text-[10px] font-bold text-muted-foreground opacity-60 leading-tight">{m.desc}</p>
                      </div>
                   </motion.button>
                 ))}
              </div>
           </div>
        )}

        {/* Active Method Form */}
        <AnimatePresence mode="wait">
           {method && (
              <motion.div
                key={method}
                initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}
                className="glass-card p-6 rounded-[2rem] border-primary/20 space-y-5"
              >
                 {method === 'qvapay' && (
                    <div className="text-center space-y-5">
                       <div className="size-12 mx-auto rounded-2xl bg-[#5547d8]/10 flex items-center justify-center">
                          <Wallet className="size-6 text-[#5547d8]" />
                       </div>
                       <div className="space-y-1">
                          <h4 className="text-lg font-black uppercase">PalomaGest Pro 1 Año</h4>
                          <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50">Pago con saldo QvaPay</p>
                       </div>
                       <div className="p-4 rounded-2xl bg-[#5547d8]/5 border border-[#5547d8]/10">
                          <p className="text-[9px] font-black uppercase tracking-widest text-[#5547d8] mb-1">Precio</p>
                          <p className="text-3xl font-black tracking-tight">{PRO_PRICE_QUSD} qUSD</p>
                          <p className="text-[9px] font-bold text-muted-foreground mt-1 opacity-60">≈ {PRO_PRICE_USD} USD · 1 año del plan Pro · el enlace de pago caduca en 24 h</p>
                       </div>

                       {!qpWaiting ? (
                          <Button
                            onClick={handleQvaPayPayment}
                            disabled={loading}
                            className="w-full btn-auto h-14 rounded-2xl bg-[#5547d8] text-white font-black uppercase tracking-widest text-[11px] shadow-xl shadow-[#5547d8]/10"
                          >
                             {loading ? (
                                <Loader2 className="size-4 animate-spin" />
                             ) : (
                                <>
                                   <Wallet className="size-4 mr-2" />
                                   Pagar {PRO_PRICE_QUSD} qUSD con QvaPay
                                </>
                             )}
                          </Button>
                       ) : (
                          <div className="space-y-3">
                             <div className="flex items-center justify-center gap-3 p-4 rounded-2xl bg-primary/5 border border-primary/10">
                                <Loader2 className="size-5 animate-spin text-primary" />
                                <p className="text-[10px] font-black uppercase tracking-widest text-primary">
                                   {isQvaPay() ? 'Confirmando tu pago…' : 'Esperando tu pago en QvaPay…'}
                                </p>
                             </div>
                             {!isQvaPay() && qpInvoice && (
                                <a
                                  href={qpInvoice.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center justify-center gap-2 p-3 rounded-2xl bg-[#5547d8]/10 border border-[#5547d8]/20 text-[10px] font-black uppercase tracking-widest text-[#5547d8]"
                                >
                                   <ExternalLink className="size-3.5" />
                                   Abrir el pago de nuevo
                                </a>
                             )}
                             <Button
                               variant="outline"
                               onClick={() => qpInvoice && void checkQvaPayStatus(qpInvoice.uuid)}
                               className="w-full btn-auto h-12 rounded-2xl font-black uppercase tracking-widest text-[10px]"
                             >
                                Ya pagué — Comprobar ahora
                             </Button>
                             <Button
                               variant="ghost"
                               onClick={() => { stopQpPolling(); setQpInvoice(null); setQpWaiting(false); }}
                               className="w-full text-[10px] font-black uppercase opacity-30 hover:opacity-100"
                             >
                                Dejar de esperar
                             </Button>
                          </div>
                       )}

                       <p className="text-[9px] font-bold text-muted-foreground opacity-50 leading-relaxed">
                          {isQvaPay()
                            ? 'Si ya pagaste y tarda un poco, no te preocupes: la licencia se activa sola en cuanto QvaPay confirma el pago.'
                            : 'Se abre qvapay.com para completar el pago con tu saldo. Al volver aquí, comprobamos el estado automáticamente.'}
                       </p>
                    </div>
                 )}

                 {method === 'stars' && (
                    <div className="text-center space-y-5">
                       <Sparkles className="size-10 text-amber-500 mx-auto animate-pulse" />
                       <div className="space-y-1">
                          <h4 className="text-lg font-black uppercase">PalomaGest Pro 1 Año</h4>
                          <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50">Activación mediante Telegram Stars</p>
                       </div>
                       <div className="p-4 rounded-2xl bg-amber-500/5 border border-amber-500/10">
                          <p className="text-[9px] font-black uppercase tracking-widest text-amber-500 mb-1">Precio</p>
                          <p className="text-3xl font-black tracking-tight">{PRO_PRICE_STARS} ⭐ Stars</p>
                          <p className="text-[9px] font-bold text-muted-foreground mt-1 opacity-60">≈ {PRO_PRICE_USD} USD · 1 año del plan Pro</p>
                       </div>
                       <Button onClick={handleStarsPayment} disabled={loading} className="w-full btn-auto h-14 rounded-2xl bg-amber-500 text-white font-black uppercase tracking-widest text-[11px] shadow-xl shadow-amber-500/10">
                          {loading ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <>
                              <Sparkles className="size-4 mr-2" />
                              Pagar {PRO_PRICE_STARS} Stars
                            </>
                          )}
                       </Button>
                    </div>
                 )}

                 {method === 'manual' && (
                    <div className="space-y-5">
                       <div className="flex items-start gap-4 p-4 rounded-2xl bg-primary/5 border border-primary/10">
                          <AlertCircle className="size-6 text-primary shrink-0" />
                          <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest leading-relaxed">
                            Al confirmar, el bot te enviará por Telegram los datos de la tarjeta para la transferencia en CUP (método para usuarios en Cuba). Después de pagar, envía la captura del comprobante a ese mismo bot y el administrador activará tu licencia.
                          </p>
                       </div>
                       <Button onClick={handleManualRequest} disabled={loading} className="w-full btn-auto h-14 rounded-2xl bg-primary text-white font-black uppercase tracking-widest text-[11px] shadow-xl shadow-primary/10">
                          {loading ? <Loader2 className="size-4 animate-spin" /> : 'Confirmar Solicitud'}
                       </Button>
                    </div>
                 )}

                 {method === 'gift' && (
                    <div className="space-y-5 text-center">
                       <div className="space-y-2">
                          <Label className="text-[10px] font-black uppercase tracking-widest opacity-40">Introduce Clave de Canje</Label>
                          <Input
                             placeholder="XXXX-XXXX-XXXX-XXXX"
                             value={giftKey}
                             onChange={e => setGiftKey(e.target.value.toUpperCase().slice(0, 19))}
                             className="h-14 rounded-2xl bg-background/50 border-none font-mono text-center text-lg tracking-[0.2em] shadow-sm"
                          />
                       </div>
                       <Button onClick={handleGiftActivation} disabled={loading || giftKey.length < 16} className="w-full btn-auto h-14 rounded-2xl bg-violet-600 text-white font-black uppercase tracking-widest text-[11px] shadow-xl shadow-violet-500/10">
                          {loading ? <Loader2 className="size-4 animate-spin" /> : 'Validar Clave Gift'}
                       </Button>
                    </div>
                 )}

                 <Button variant="ghost" onClick={() => setMethod(null)} className="w-full text-[10px] font-black uppercase opacity-30 hover:opacity-100">Cancelar Selección</Button>
              </motion.div>
           )}
        </AnimatePresence>

        {/* Features Comparison */}
        <div className="glass-card p-6 rounded-[2.5rem] space-y-6">
           <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground opacity-50 ml-2">Ventajas Premium</p>
           <div className="grid gap-3">
              {[
                { label: 'Acceso Total: Cría, Sanidad y Logística.', icon: ShieldCheck, color: 'text-success' },
                { label: 'Sincronización Multi-Cloud Tiempo Real.', icon: Smartphone, color: 'text-primary' },
                { label: 'Soporte Prioritario PalomaGest 24/7.', icon: Clock, color: 'text-violet-500' }
              ].map((feat, i) => (
                <div key={i} className="flex items-center gap-4">
                   <div className="size-8 rounded-xl bg-background/50 flex items-center justify-center">
                      <feat.icon size={16} className={feat.color} />
                   </div>
                   <span className="text-[11px] font-bold text-foreground/80 leading-tight">{feat.label}</span>
                </div>
              ))}
           </div>
        </div>
      </div>
    </div>
  );
}

function Loader2({ className }: { className?: string }) {
  return <Clock className={`animate-spin ${className}`} />;
}
