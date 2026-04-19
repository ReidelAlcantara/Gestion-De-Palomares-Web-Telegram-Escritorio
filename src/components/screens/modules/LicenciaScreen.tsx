// ============================================
// LICENCIA SCREEN - Módulo 9 - PalomaGest
// Pantalla de gestión de licencias.
// Muestra:
// - Icono decorativo con estado animado
// - Campo para ingresar clave de licencia (16 caracteres)
// - Estado de la licencia (activa/inactiva/expirada)
// - Información sobre lo que proporciona la licencia
// - Almacenamiento local en localStorage
//   (Google Apps Script integration es trabajo futuro)
// ============================================
'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Key,
  ShieldCheck,
  ShieldX,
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
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import { useAppStore } from '@/store/app-store';
import { apiFetch } from '@/lib/api';
import { isTelegram } from '@/lib/platform';

// ============================================
// Componente LicenciaScreen - Sistema Mixto (1 Año)
// ============================================
export function LicenciaScreen() {
  const { isPremium, licenseActivatedAt, licenseExpiresAt, hasPendingRequest, setLicenseStatus, userData, trialInfo } = useAppStore();
  
  // Estados locales para UI
  const [method, setMethod] = useState<'stars' | 'manual' | 'gift' | null>(null);
  const [giftKey, setGiftKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(true);

  // ============================================
  // Cargar estado real desde el servidor al montar
  // ============================================
  useEffect(() => {
    fetchStatus();
  }, []);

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
          data.trialInfo || undefined
        );
      }
    } catch (error) {
      console.error('Error fetching license status:', error);
    } finally {
      setCheckingStatus(false);
    }
  };

  // ============================================
  // Método 1: Pago con Telegram Stars
  // ============================================
  const handleStarsPayment = async () => {
    if (!isTelegram()) {
      toast.error('El pago con Estrellas solo está disponible desde la app de Telegram.');
      return;
    }

    toast.info('Iniciando pago con Telegram Stars...');
    const webapp = (window as any).Telegram?.WebApp;
    if (webapp) {
      // En una implementación real, aquí llamaríamos a un api para obtener la URL de la factura
      // webapp.openInvoice(url);
      toast.warning('La integración de facturación Stars requiere configuración avanzada en BotFather.');
    }
  };

  // ============================================
  // Método 2: Solicitud de Activación Manual
  // ============================================
  const handleManualRequest = async () => {
    if (!userData) {
      toast.error('Debes estar registrado para solicitar una licencia.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch('/api/license/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'MANUAL',
          notes: 'Solicitud manual desde la aplicación.',
        }),
      });

      if (res.ok) {
        toast.success('Solicitud enviada. El administrador te notificará por el Bot.');
        fetchStatus();
      } else {
        const err = await res.json();
        toast.error(err.error || 'Error al enviar solicitud.');
      }
    } catch (error) {
      toast.error('Error de conexión.');
    } finally {
      setLoading(false);
    }
  };

  // ============================================
  // Método 3: Activación por Clave de Regalo
  // ============================================
  const handleGiftActivation = async () => {
    const clean = giftKey.replace(/-/g, '').toUpperCase();
    if (clean.length < 16) {
      toast.error('La clave debe tener 16 caracteres.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch('/api/license/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          licenseKey: clean,
        }),
      });

      if (res.ok) {
        toast.success('¡Licencia Gift activada con éxito! 🎉');
        setGiftKey('');
        setMethod(null);
        fetchStatus();
      } else {
        const err = await res.json();
        toast.error(err.error || 'Clave inválida o ya usada.');
      }
    } catch (error) {
      toast.error('Error de conexión.');
    } finally {
      setLoading(false);
    }
  };

  // Helpers de visualización
  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return 'N/A';
    return new Date(dateStr).toLocaleDateString('es-ES', {
      day: '2-digit', month: '2-digit', year: 'numeric'
    });
  };

  if (checkingStatus) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <div className="size-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
        <p className="text-sm text-muted-foreground">Verificando estado de licencia...</p>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="min-h-screen pb-6"
    >
      {/* Cabecera */}
      <div className="px-4 pt-4 pb-2 flex items-center gap-2">
        <div className="flex items-center justify-center size-9 rounded-lg bg-primary/10">
          <Key className="size-[18px] text-primary" />
        </div>
        <h1 className="text-xl font-bold text-foreground">Suscripción Premium</h1>
      </div>

      <div className="px-4 mt-4 space-y-4">
        {/* Tarjeta de Estado Actual */}
        <motion.div className="glass-card p-6 relative overflow-hidden">
          {/* Fondo Decorativo */}
          <div className={`absolute top-0 right-0 size-24 blur-3xl opacity-20 ${isPremium ? 'bg-green-500' : 'bg-primary'}`} />
          
          <div className="flex flex-col items-center text-center">
            <motion.div
              animate={{ scale: isPremium ? [1, 1.05, 1] : 1 }}
              transition={{ repeat: Infinity, duration: 3 }}
              className={`size-20 rounded-2xl flex items-center justify-center mb-4 text-white shadow-lg ${
                isPremium 
                  ? (trialInfo?.isTrialActive && !licenseExpiresAt 
                      ? 'bg-gradient-to-br from-blue-400 to-blue-600' 
                      : 'bg-gradient-to-br from-green-400 to-green-600')
                  : 'bg-gradient-to-br from-red-400 to-red-600'
              }`}
            >
              {isPremium ? <ShieldCheck className="size-10" /> : <ShieldX className="size-10" />}
            </motion.div>

            <h3 className="text-xl font-bold text-foreground capitalize">
              {isPremium
                ? (trialInfo?.isTrialActive && !licenseExpiresAt ? 'Periodo de Prueba' : 'Miembro Premium')
                : 'Acceso Bloqueado'}
            </h3>

            {/* Status Badge - Trial or Premium */}
            {trialInfo?.isTrialActive && !licenseExpiresAt && isPremium && (
              <div className="mt-3 px-4 py-1.5 bg-blue-500/10 border border-blue-500/20 rounded-full flex items-center gap-2">
                <Clock className="size-3 text-blue-500" />
                <span className="text-[10px] font-bold text-blue-600 uppercase tracking-widest">Prueba • {trialInfo.trialDaysLeft} Días</span>
              </div>
            )}

            {licenseExpiresAt && isPremium && (
              <div className="mt-3 px-4 py-1.5 bg-green-500/10 border border-green-500/20 rounded-full flex items-center gap-2">
                <CheckCircle2 className="size-3 text-green-500" />
                <span className="text-[10px] font-bold text-green-600 uppercase tracking-widest">Premium • Activo</span>
              </div>
            )}

            {!isPremium && !hasPendingRequest && (
              <div className="mt-3 px-4 py-1.5 bg-red-500/10 border border-red-500/20 rounded-full flex items-center gap-2">
                <XCircle className="size-3 text-red-500" />
                <span className="text-[10px] font-bold text-red-600 uppercase tracking-widest">Licencia Requerida</span>
              </div>
            )}

            {hasPendingRequest && !isPremium && (
              <div className="mt-3 px-4 py-1.5 bg-amber-500/10 border border-amber-500/20 rounded-full flex items-center gap-2">
                <Clock className="size-3 text-amber-500 animate-pulse" />
                <span className="text-[10px] font-bold text-amber-600 uppercase tracking-widest">Pendiente de Aprobación</span>
              </div>
            )}

            {/* Dates Information */}
            <div className="mt-4 space-y-2 w-full">
              {licenseActivatedAt && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Fecha de Activación:</span>
                  <span className="font-medium text-foreground">{formatDate(licenseActivatedAt)}</span>
                </div>
              )}

              {licenseExpiresAt && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Fecha de Expiración:</span>
                  <span className="font-medium text-foreground">{formatDate(licenseExpiresAt)}</span>
                </div>
              )}

              {trialInfo?.isTrialActive && !licenseExpiresAt && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Expira Prueba:</span>
                  <span className="font-medium text-foreground">{formatDate(trialInfo.trialExpiresAt)}</span>
                </div>
              )}
            </div>

            {/* Description */}
            <p className="text-sm text-muted-foreground mt-3 max-w-[250px]">
              {licenseExpiresAt
                ? 'Tu suscripción premium está activa. Disfruta de todas las funciones sin restricciones.'
                : trialInfo?.isTrialActive
                ? `Disfruta de todas las funciones gratis. Te quedan ${trialInfo.trialDaysLeft} días.`
                : hasPendingRequest
                ? 'Solicitud de activación pendiente de revisión.'
                : 'Tu periodo de prueba ha terminado. Activa una licencia para continuar.'}
            </p>
          </div>
        </motion.div>

        {/* Opciones de Activación (Solo si no es premium) */}
        {!isPremium && !hasPendingRequest && (
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-muted-foreground px-1">Elige un método de activación</h3>
            
            <div className="grid grid-cols-1 gap-3">
              {/* Opción 1: Telegram Stars */}
              <button
                onClick={() => setMethod('stars')}
                className={`p-4 rounded-xl border transition-all flex items-center gap-4 text-left ${
                  method === 'stars' ? 'border-amber-500 bg-amber-500/5' : 'border-border bg-card hover:bg-muted/50'
                }`}
              >
                <div className="size-11 rounded-lg bg-amber-500/10 flex items-center justify-center text-amber-500">
                  <Star className="size-6 fill-amber-500" />
                </div>
                <div>
                  <h4 className="font-bold text-foreground text-sm flex items-center gap-2">
                    Telegram Stars <span className="text-[10px] bg-amber-500 text-white px-1.5 rounded-full font-normal">Automático</span>
                  </h4>
                  <p className="text-[11px] text-muted-foreground mt-0.5">Activación inmediata mediante pago seguro en Telegram.</p>
                </div>
              </button>

              {/* Opción 2: Manual */}
              <button
                onClick={() => setMethod('manual')}
                className={`p-4 rounded-xl border transition-all flex items-center gap-4 text-left ${
                  method === 'manual' ? 'border-primary bg-primary/5' : 'border-border bg-card hover:bg-muted/50'
                }`}
              >
                <div className="size-11 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
                  <Send className="size-6" />
                </div>
                <div>
                  <h4 className="font-bold text-foreground text-sm flex items-center gap-2">
                    Solicitud Manual <span className="text-[10px] bg-primary text-white px-1.5 rounded-full font-normal">Semiauto</span>
                  </h4>
                  <p className="text-[11px] text-muted-foreground mt-0.5">Envía una solicitud al admin y paga por transferencia o efectivo.</p>
                </div>
              </button>

              {/* Opción 3: Clave Gift */}
              <button
                onClick={() => setMethod('gift')}
                className={`p-4 rounded-xl border transition-all flex items-center gap-4 text-left ${
                  method === 'gift' ? 'border-violet-500 bg-violet-500/5' : 'border-border bg-card hover:bg-muted/50'
                }`}
              >
                <div className="size-11 rounded-lg bg-violet-500/10 flex items-center justify-center text-violet-500">
                  <Gift className="size-6" />
                </div>
                <div>
                  <h4 className="font-bold text-foreground text-sm flex items-center gap-2">
                    Clave de Regalo <span className="text-[10px] bg-violet-500 text-white px-1.5 rounded-full font-normal">Canje</span>
                  </h4>
                  <p className="text-[11px] text-muted-foreground mt-0.5">Tengo un código de 16 caracteres para canjear.</p>
                </div>
              </button>
            </div>

            {/* Formulario según método seleccionado */}
            <AnimatePresence mode="wait">
              {method && (
                <motion.div
                  key={method}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="glass-card p-5 mt-2 border-primary/20"
                >
                  {method === 'stars' && (
                    <div className="space-y-4 text-center">
                      <Zap className="size-8 text-amber-500 mx-auto" />
                      <div>
                        <p className="text-sm font-bold text-foreground">Suscripción Anual PalomaGest</p>
                        <p className="text-xs text-muted-foreground mt-1 text-balance">
                          Paga con tus estrellas de Telegram y obtén acceso premium al instante por 1 año.
                        </p>
                      </div>
                      <Button onClick={handleStarsPayment} className="w-full bg-amber-500 hover:bg-amber-600 text-white font-bold h-11 rounded-xl">
                        Pagar con Estrellas ⭐️
                      </Button>
                    </div>
                  )}

                  {method === 'manual' && (
                    <div className="space-y-4">
                      <div className="flex items-start gap-2 bg-primary/5 p-3 rounded-lg border border-primary/10">
                        <AlertCircle className="size-4 text-primary mt-0.5 flex-shrink-0" />
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          Al solicitar la activación, notificaremos a <strong>Reid Alcantara</strong>. Una vez confirmada tu solicitud, el administrador activará tu cuenta manualmente.
                        </p>
                      </div>
                      <Button 
                        onClick={handleManualRequest} 
                        disabled={loading}
                        className="w-full bg-primary hover:bg-primary/90 text-white font-bold h-11 rounded-xl"
                      >
                        {loading ? 'Enviando...' : 'Confirmar Solicitud Manual'}
                      </Button>
                    </div>
                  )}

                  {method === 'gift' && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label className="text-xs text-muted-foreground ml-1">Ingresa el código de 16 caracteres</Label>
                        <Input
                          placeholder="XXXX-XXXX-XXXX-XXXX"
                          value={giftKey}
                          onChange={(e) => {
                            const val = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
                            setGiftKey(val.slice(0, 19));
                          }}
                          className="h-12 text-center font-mono tracking-widest text-lg bg-background"
                        />
                      </div>
                      <Button 
                        onClick={handleGiftActivation} 
                        disabled={loading || giftKey.replace(/-/g, '').length < 16}
                        className="w-full bg-violet-600 hover:bg-violet-700 text-white font-bold h-11 rounded-xl"
                      >
                        {loading ? 'Validando...' : 'Canjear Código'}
                      </Button>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Información Adicional */}
        <div className="glass-card p-4">
          <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <Info className="size-3" />
            Beneficios Premium
          </h3>
          <div className="grid grid-cols-1 gap-3">
            <div className="flex items-center gap-3">
              <div className="size-7 rounded bg-green-500/10 flex items-center justify-center text-green-500">
                <ShieldCheck className="size-4" />
              </div>
              <p className="text-xs text-muted-foreground">Acceso total a Cría, Sanidad y Competencia.</p>
            </div>
            <div className="flex items-center gap-3">
              <div className="size-7 rounded bg-primary/10 flex items-center justify-center text-primary">
                <Smartphone className="size-4" />
              </div>
              <p className="text-xs text-muted-foreground">Sincronización multi-dispositivo en tiempo real.</p>
            </div>
            <div className="flex items-center gap-3">
              <div className="size-7 rounded bg-violet-500/10 flex items-center justify-center text-violet-500">
                <Clock className="size-4" />
              </div>
              <p className="text-xs text-muted-foreground">Actualizaciones prioritarias y soporte 24/7.</p>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
