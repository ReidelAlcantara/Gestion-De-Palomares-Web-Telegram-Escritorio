// ============================================
// WEB LOGIN SCREEN - PalomaGest (v5.0)
// Pantalla de inicio de sesión con 3 opciones:
// 1. Telegram ID + código 6 dígitos (retirada progresiva, F6)
// 2. Continuar con Google (GIS en modo redirect —
//    NEXT_PUBLIC_GOOGLE_CLIENT_ID requerido en build)
// 3. Entrar con QvaPay (F5): código de vinculación que se canjea
//    desde la mini-app de QvaPay (patrón WhatsApp Web). El mismo
//    flujo sirve para web, PWA y APK (el WebView abre el origin
//    público; el código evita depender de deep links).
//
// v4.2.0: ELIMINADO el acceso por email+contraseña (registro básico
// sin verificación). Solo Telegram y Google. Las cuentas creadas
// antes con correo entran con Google usando el MISMO correo: el
// flujo vincula la cuenta automáticamente y conserva los datos.
// El error del callback de Google (si lo hubo) llega por
// sessionStorage y se muestra aquí.
// ============================================
'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Send, KeyRound, ArrowLeft, Globe, Loader2, CheckCircle2, ShieldCheck, Plus, Wallet, Smartphone, Clock, RefreshCw } from 'lucide-react';
import { useAuth, GOOGLE_ERROR_KEY } from '@/components/providers/AuthProvider';
import { useAppStore } from '@/store/app-store';
import { apiFetch } from '@/lib/api';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { haptic } from '@/lib/haptics';
import { postAuthScreen } from '@/lib/flow';
import { APP_VERSION } from '@/lib/version';
import { useQvaPay } from '@/components/providers/QvaPayProvider';
import { GoogleSignInButton } from './GoogleSignInButton';
import { QvaPayLoginCard } from './QvaPayLoginCard';

type LoginMethod = 'select' | 'telegram' | 'qvapay';
type TelegramStep = 'telegram-id' | 'verify-code' | 'success';
type QvaPayLinkStep = 'waiting' | 'linked' | 'expired';

export function WebLoginScreen() {
  const [method, setMethod] = useState<LoginMethod>('select');

  // Telegram state
  const [tgStep, setTgStep] = useState<TelegramStep>('telegram-id');
  const [telegramId, setTelegramId] = useState('');
  const [code, setCode] = useState('');
  const [tgUsername, setTgUsername] = useState('');

  // QvaPay link state (F5): código + expiración + paso del flujo
  const [qpCode, setQpCode] = useState<string | null>(null);
  const [qpExpiresAt, setQpExpiresAt] = useState<number | null>(null);
  const [qpStep, setQpStep] = useState<QvaPayLinkStep>('waiting');
  const [qpSecondsLeft, setQpSecondsLeft] = useState(0);

  // v4.2.0: el error del callback de Google llega por sessionStorage —
  // se consume en el initializer (una sola vez, sin effect/setState)
  const [error, setError] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      const googleError = sessionStorage.getItem(GOOGLE_ERROR_KEY);
      if (googleError) {
        sessionStorage.removeItem(GOOGLE_ERROR_KEY);
        return googleError;
      }
    } catch {
      /* sin sessionStorage */
    }
    return '';
  });
  const [isLoading, setIsLoading] = useState(false);
  const { login } = useAuth();
  const { isQvaPay } = useQvaPay();
  const navigate = useAppStore((s) => s.navigate);
  const setRegistered = useAppStore((s) => s.setRegistered);
  const setTipsCompleted = useAppStore((s) => s.setTipsCompleted);
  const setUserData = useAppStore((s) => s.setUserData);

  // ============================================
  // Sesión común (Telegram verify-code / QvaPay link): aplica el
  // JWT de 30 días y salta al onboarding o dashboard según la cuenta.
  // ============================================
  const applyWebSession = (token: string, user: {
    username?: string | null;
    loftName?: string | null;
    loftPhoto?: string | null;
    location?: string | null;
    tipsCompleted?: boolean;
  }) => {
    login(token, user as Parameters<typeof login>[1]);
    setRegistered(true);
    // FIX (auditoría B-1): `|| true` comía cualquier false — el flag
    // debe reflejar el estado real del servidor
    setTipsCompleted(Boolean(user.tipsCompleted));
    setUserData({
      username: user.username ?? '',
      loftName: user.loftName ?? null,
      loftPhoto: user.loftPhoto ?? null,
      location: user.location ?? null,
    });
    haptic.success();
    navigate(postAuthScreen(user as Parameters<typeof postAuthScreen>[0]));
  };

  // ============================================
  // Telegram login handlers
  // ============================================
  const handleRequestCode = async () => {
    if (!telegramId.trim()) { setError('Ingresa tu ID de Telegram'); return; }
    setIsLoading(true); setError('');
    try {
      const res = await apiFetch('/api/auth/desktop/request-code', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramId: telegramId.trim() }),
      });
      const data = await res.json();
      if (res.ok) { setTgUsername(data.username || ''); setTgStep('verify-code'); }
      else setError(data.error || 'Error al enviar el código');
    } catch { setError('Error de conexión'); }
    finally { setIsLoading(false); }
  };

  const handleVerifyCode = async () => {
    if (!code.trim() || code.length !== 6) { setError('Ingresa el código de 6 dígitos'); return; }
    setIsLoading(true); setError('');
    try {
      const res = await apiFetch('/api/auth/desktop/verify-code', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramId: telegramId.trim(), code: code.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        setTgStep('success');
        // v4.0.0: sin palomar configurado → paso 2 antes del dashboard
        setTimeout(() => applyWebSession(data.token, data.user), 1500);
      } else setError(data.error || 'Código inválido');
    } catch { setError('Error de conexión'); }
    finally { setIsLoading(false); }
  };

  // ============================================
  // QvaPay link handlers (F5 — plan §7-F5)
  // ============================================

  /** Pide un código nuevo al servidor y pasa a la vista de espera. */
  const startQvaPayLink = async () => {
    setIsLoading(true); setError('');
    try {
      const res = await apiFetch('/api/auth/qvapay-link/start', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setQpCode(data.code);
        setQpExpiresAt(new Date(data.expiresAt).getTime());
        setQpStep('waiting');
        setMethod('qvapay');
        haptic.tick();
      } else setError(data.error || 'No se pudo generar el código');
    } catch { setError('Error de conexión'); }
    finally { setIsLoading(false); }
  };

  /** Cancela la espera: qpCode=null desmonta el polling y vuelve a
   *  la selección de método. */
  const cancelQvaPayLink = () => {
    setQpCode(null);
    setQpExpiresAt(null);
    setQpStep('waiting');
    setError('');
    setMethod('select');
  };

  // Cuenta atrás visual del código (mm:ss). Se detiene al cambiar de
  // código (reenvío) o al salir de la vista.
  useEffect(() => {
    if (!qpExpiresAt) return;
    const tick = () => {
      const left = Math.max(0, Math.floor((qpExpiresAt - Date.now()) / 1000));
      setQpSecondsLeft(left);
      if (left === 0) setQpStep((step) => (step === 'waiting' ? 'expired' : step));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [qpExpiresAt]);

  // Polling ligero: GET /status cada 3.5 s mientras el código esté
  // vivo. ~171 llamadas en los 10 min de vida — lejos del límite
  // global (300/60 s): el flujo completo no lo dispara (criterio F5).
  useEffect(() => {
    if (!qpCode) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      if (stopped) return;
      try {
        const res = await apiFetch(`/api/auth/qvapay-link/status?code=${qpCode}`);
        if (stopped) return;
        if (res.ok) {
          const data = await res.json();
          if (data.status === 'linked' && data.token && data.user) {
            setQpStep('linked');
            // Breve confirmación visual; luego la sesión se aplica y
            // el shell anima la transición al dashboard/onboarding
            setTimeout(() => applyWebSession(data.token, data.user), 600);
            return;
          }
          if (data.status === 'expired' || data.status === 'invalid') {
            setQpStep((step) => (step === 'waiting' ? 'expired' : step));
            return;
          }
        }
      } catch {
        /* red intermitente: el siguiente tick reintenta */
      }
      if (!stopped) timer = setTimeout(poll, 3500);
    };

    poll();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [qpCode]);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="min-h-screen bg-background flex flex-col items-center justify-center p-6 relative overflow-hidden"
    >
      <div className="absolute top-0 right-0 size-80 bg-primary/10 rounded-full blur-[50px] -mr-40 -mt-40" />
      <div className="absolute bottom-0 left-0 size-80 bg-secondary/10 rounded-full blur-[50px] -ml-40 -mb-40" />

      <div className="relative z-10 w-full max-w-sm flex flex-col items-center">
        {/* Brand */}
        <motion.div initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="flex flex-col items-center gap-6 mb-10">
          <div className="relative">
            {[1, 2].map((i) => (
              <motion.div key={i} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: [1, 1.8], opacity: [0.3, 0] }}
                transition={{ duration: 3, repeat: Infinity, delay: i * 1.5, ease: "easeOut" }}
                className="absolute inset-0 rounded-2xl bg-primary/20" />
            ))}
            {/* Icono oficial de la app — el mismo que la APK Android */}
            <div className="relative size-20 rounded-[2.2rem] p-1 shadow-2xl shadow-primary/20 bg-gradient-to-br from-primary via-primary/90 to-secondary">
              <img src="/icons/icon-512.png" alt="PalomaGest" className="size-full rounded-[2rem] object-cover border border-white/20" draggable={false} />
            </div>
          </div>
          <div className="text-center">
            <h1 className="text-3xl font-black tracking-[-0.05em] uppercase leading-none italic">Paloma<span className="text-primary italic">Gest</span></h1>
            <p className="text-[10px] font-black uppercase tracking-[0.4em] text-muted-foreground opacity-50 mt-2">Web Prime</p>
          </div>
        </motion.div>

        {/* Mini-app QvaPay (F3): la mini-app NO ofrece otros métodos
            de login (directriz oficial). Si alguien aterriza aquí
            dentro del contenedor, se muestra solo la tarjeta QvaPay. */}
        {isQvaPay ? (
          <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2 }} className="w-full">
            <QvaPayLoginCard />
          </motion.div>
        ) : (
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2 }}
          className="w-full glass-card p-8 rounded-[3rem] shadow-2xl"
        >
          <AnimatePresence mode="wait">
            {/* ============================================ */}
            {/* SELECCIÓN DE MÉTODO */}
            {/* ============================================ */}
            {method === 'select' && (
              <motion.div key="select" initial={{ x: 20, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -20, opacity: 0 }} className="space-y-4">
                <div className="text-center space-y-2 mb-4">
                  <h2 className="text-xl font-black uppercase tracking-tight">Acceso Seguro</h2>
                  <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40 leading-relaxed">
                    Elige cómo quieres acceder a tu palomar inteligente.
                  </p>
                </div>

                {/* Botón Telegram */}
                <button onClick={() => { haptic.tick(); setMethod('telegram'); setError(''); }}
                  className="w-full p-4 rounded-2xl glass-card border-2 border-transparent hover:border-primary/30 transition-all flex items-center gap-3 group"
                >
                  <div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <Send className="size-5 text-primary" />
                  </div>
                  <div className="text-left flex-1">
                    <p className="text-sm font-black uppercase tracking-tight">Telegram</p>
                    <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-50">ID + código de verificación</p>
                  </div>
                </button>

                {/* Entrar con QvaPay (F5): vinculación por código canjeada
                    en la mini-app — mismo flujo en web, PWA y APK */}
                <button onClick={() => { haptic.tick(); startQvaPayLink(); }} disabled={isLoading}
                  className="w-full p-4 rounded-2xl glass-card border-2 border-transparent hover:border-primary/30 transition-all flex items-center gap-3 group disabled:opacity-50"
                >
                  <div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center group-hover:scale-110 transition-transform">
                    {isLoading ? <Loader2 className="size-5 text-primary animate-spin" /> : <Wallet className="size-5 text-primary" />}
                  </div>
                  <div className="text-left flex-1">
                    <p className="text-sm font-black uppercase tracking-tight">Entrar con QvaPay</p>
                    <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-50">Código que canjeas en la app QvaPay</p>
                  </div>
                </button>

                {/* Continuar con Google (solo si las credenciales están
                    configuradas en build: de lo contrario null = oculto) */}
                {process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID && (
                  <>
                    <div className="flex items-center gap-3 py-1">
                      <div className="h-px flex-1 bg-border/50" />
                      <span className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-40">o</span>
                      <div className="h-px flex-1 bg-border/50" />
                    </div>
                    <GoogleSignInButton onError={setError} />
                  </>
                )}

                {/* Crear cuenta → flujo Cuenta → Palomar (Google/Telegram) */}
                <button onClick={() => { haptic.tick(); navigate('register'); setError(''); }}
                  className="w-full p-4 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white shadow-xl flex items-center gap-3 group"
                >
                  <div className="size-10 rounded-xl bg-white/10 flex items-center justify-center group-hover:rotate-90 transition-transform duration-300">
                    <Plus className="size-5 text-white" />
                  </div>
                  <div className="text-left flex-1">
                    <p className="text-sm font-black uppercase tracking-tight">Crear Cuenta</p>
                    <p className="text-[9px] font-bold text-white/60 uppercase">Con Google o Telegram</p>
                  </div>
                </button>

                {/* v4.2.0: nota para cuentas creadas antes con correo */}
                <div className="p-3 rounded-2xl bg-primary/5 border border-primary/10">
                  <p className="text-[9px] font-bold text-muted-foreground leading-relaxed">
                    ¿Tu cuenta era de correo? Entra con <span className="text-primary">Google usando el mismo correo</span> — tu palomar se vincula automáticamente.
                  </p>
                </div>

                {error && <p className="text-[10px] font-bold text-destructive text-center uppercase tracking-widest">{error}</p>}
              </motion.div>
            )}

            {/* ============================================ */}
            {/* TELEGRAM LOGIN */}
            {/* ============================================ */}
            {method === 'telegram' && (
              <motion.div key="telegram" initial={{ x: 20, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -20, opacity: 0 }} className="space-y-6">
                <button onClick={() => { setMethod('select'); setError(''); setTgStep('telegram-id'); }} className="text-[9px] font-black uppercase tracking-widest text-muted-foreground hover:text-foreground flex items-center gap-1">
                  <ArrowLeft className="size-3" /> Volver
                </button>

                <AnimatePresence mode="wait">
                  {tgStep === 'telegram-id' && (
                    <motion.div key="tg-id" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-4">
                      <div className="text-center space-y-2">
                        <h2 className="text-xl font-black uppercase tracking-tight">Telegram ID</h2>
                        <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40">Ingresa tu ID para recibir el código</p>
                      </div>
                      <div className="space-y-2">
                        <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">ID de Telegram</Label>
                        <div className="relative group">
                          <Globe className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                          <input type="text" inputMode="numeric" placeholder="Ej: 123456789" value={telegramId}
                            onChange={(e) => { setTelegramId(e.target.value.replace(/\D/g, '')); setError(''); }}
                            onKeyDown={(e) => e.key === 'Enter' && handleRequestCode()}
                            className="w-full h-14 pl-12 pr-4 rounded-2xl bg-background/50 border-none shadow-sm font-bold text-base focus:outline-none focus:ring-2 focus:ring-primary/20" autoFocus />
                        </div>
                      </div>
                      <div className="p-3 rounded-2xl bg-primary/5 border border-primary/10">
                        <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest leading-relaxed">
                          💡 Envía <code className="bg-primary/10 px-1 rounded text-primary">/start</code> al bot <code className="bg-primary/10 px-1 rounded text-primary">@userinfobot</code> para obtener tu ID.
                        </p>
                      </div>
                      {error && <p className="text-[10px] font-bold text-destructive text-center uppercase tracking-widest">{error}</p>}
                      <Button onClick={handleRequestCode} disabled={isLoading || !telegramId.trim()} className="w-full h-14 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-[0.2em] shadow-xl">
                        {isLoading ? <Loader2 className="size-5 animate-spin" /> : <div className="flex items-center justify-center gap-2"><span>Generar Código</span><Send className="size-4" /></div>}
                      </Button>
                    </motion.div>
                  )}

                  {tgStep === 'verify-code' && (
                    <motion.div key="verify" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-4">
                      <div className="text-center space-y-2">
                        <h2 className="text-xl font-black uppercase tracking-tight">Verificación</h2>
                        <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40">
                          {tgUsername ? `¡Hola ${tgUsername}! ` : ''}Revisa tu Telegram y escribe el código.
                        </p>
                      </div>
                      <input type="text" inputMode="numeric" placeholder="000000" maxLength={6} value={code}
                        onChange={(e) => { setCode(e.target.value.replace(/\D/g, '')); setError(''); }}
                        onKeyDown={(e) => e.key === 'Enter' && handleVerifyCode()}
                        className="w-full h-16 px-4 rounded-2xl bg-background/50 border-none shadow-sm text-center text-3xl font-black tracking-[0.3em] text-primary focus:outline-none focus:ring-2 focus:ring-primary/20" autoFocus />
                      {error && <p className="text-[10px] font-bold text-destructive text-center uppercase tracking-widest">{error}</p>}
                      <Button onClick={handleVerifyCode} disabled={isLoading || code.length !== 6} className="w-full h-14 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-[0.2em] shadow-xl">
                        {isLoading ? <Loader2 className="size-5 animate-spin" /> : <div className="flex items-center justify-center gap-2"><span>Vincular Cuenta</span><KeyRound className="size-4" /></div>}
                      </Button>
                      <div className="flex items-center justify-between px-2">
                        <button onClick={() => { setTgStep('telegram-id'); setCode(''); setError(''); }} className="text-[9px] font-black uppercase tracking-widest text-muted-foreground hover:text-foreground flex items-center gap-1">
                          <ArrowLeft className="size-3" /> Volver
                        </button>
                        <button onClick={() => { setCode(''); setError(''); handleRequestCode(); }} disabled={isLoading} className="text-[9px] font-black uppercase tracking-widest text-primary hover:opacity-70">Reenviar</button>
                      </div>
                    </motion.div>
                  )}

                  {tgStep === 'success' && (
                    <motion.div key="success" initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="flex flex-col items-center gap-6 py-8">
                      <div className="relative">
                        <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 15 }}
                          className="size-24 rounded-[2.5rem] bg-emerald-500/10 flex items-center justify-center text-emerald-500 shadow-inner">
                          <CheckCircle2 className="size-12" />
                        </motion.div>
                        <div className="absolute inset-0 rounded-[2.5rem] bg-emerald-500 animate-ping opacity-10" />
                      </div>
                      <div className="text-center space-y-2">
                        <h2 className="text-2xl font-black uppercase tracking-tight italic">¡Vinculado!</h2>
                        <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40">Sincronizando palomar...</p>
                      </div>
                      <div className="win11-spinner" />
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}

            {/* ============================================ */}
            {/* QVAPAY LINK — CÓDIGO DE VINCULACIÓN (F5) */}
            {/* ============================================ */}
            {method === 'qvapay' && (
              <motion.div key="qvapay" initial={{ x: 20, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -20, opacity: 0 }} className="space-y-6">
                <button onClick={cancelQvaPayLink} className="text-[9px] font-black uppercase tracking-widest text-muted-foreground hover:text-foreground flex items-center gap-1">
                  <ArrowLeft className="size-3" /> Volver
                </button>

                {qpStep === 'waiting' && (
                  <motion.div key="qp-waiting" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-5">
                    <div className="text-center space-y-2">
                      <h2 className="text-xl font-black uppercase tracking-tight">Entrar con QvaPay</h2>
                      <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40 leading-relaxed">
                        Abre PalomaGest en la app de QvaPay y canjea este código.
                      </p>
                    </div>

                    {/* Código grande + cuenta atrás */}
                    <div className="relative p-6 rounded-3xl bg-primary/5 border border-primary/20 text-center overflow-hidden">
                      <p className="text-4xl font-black tracking-[0.25em] text-primary select-all" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {qpCode}
                      </p>
                      <div className="flex items-center justify-center gap-1.5 mt-3">
                        <Loader2 className="size-3 text-primary animate-spin" />
                        <p className="text-[9px] font-black uppercase tracking-widest text-primary">
                          Esperando confirmación · {String(Math.floor(qpSecondsLeft / 60)).padStart(2, '0')}:{String(qpSecondsLeft % 60).padStart(2, '0')}
                        </p>
                      </div>
                      {/* Barra de vida del código */}
                      <div className="h-1 rounded-full bg-primary/10 overflow-hidden mt-4">
                        <div className="h-full bg-gradient-to-r from-primary to-secondary transition-all duration-1000 ease-linear"
                          style={{ width: `${Math.max(0, Math.min(100, (qpSecondsLeft / 600) * 100))}%` }} />
                      </div>
                    </div>

                    {/* Instrucciones (móvil en la otra mano) */}
                    <div className="space-y-3 p-4 rounded-2xl bg-muted/10 border border-white/5">
                      <div className="flex items-start gap-3">
                        <div className="size-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 text-[10px] font-black">1</div>
                        <p className="text-[10px] font-bold text-muted-foreground leading-relaxed">
                          En tu teléfono, abre la app de <span className="text-primary font-black">QvaPay</span> y entra a la mini-app <span className="text-foreground">PalomaGest</span>.
                        </p>
                      </div>
                      <div className="flex items-start gap-3">
                        <div className="size-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 text-[10px] font-black">2</div>
                        <p className="text-[10px] font-bold text-muted-foreground leading-relaxed">
                          Ve a <span className="text-foreground">Configuración → Sistema → Vincular sesión web</span>.
                        </p>
                      </div>
                      <div className="flex items-start gap-3">
                        <div className="size-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 text-[10px] font-black">3</div>
                        <p className="text-[10px] font-bold text-muted-foreground leading-relaxed">
                          Escribe el código de arriba. Al confirmar, esta pantalla entrará sola.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between px-2">
                      <p className="text-[8px] font-black uppercase tracking-[0.3em] text-muted-foreground/40 flex items-center gap-1">
                        <Smartphone className="size-3" /> No compartas el código
                      </p>
                      <button onClick={() => { setQpCode(null); startQvaPayLink(); }} disabled={isLoading}
                        className="text-[9px] font-black uppercase tracking-widest text-primary hover:opacity-70 disabled:opacity-50">
                        Reenviar código
                      </button>
                    </div>
                  </motion.div>
                )}

                {qpStep === 'expired' && (
                  <motion.div key="qp-expired" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-5 text-center">
                    <div className="size-20 rounded-[2rem] bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto">
                      <Clock className="size-9" />
                    </div>
                    <div className="space-y-2">
                      <h2 className="text-xl font-black uppercase tracking-tight">Código Expirado</h2>
                      <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40 leading-relaxed">
                        Pasaron los 10 minutos. Genera uno nuevo y canjéalo en la mini-app.
                      </p>
                    </div>
                    <Button onClick={() => { setQpCode(null); startQvaPayLink(); }} disabled={isLoading} className="w-full h-14 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-[0.2em] shadow-xl">
                      {isLoading ? <Loader2 className="size-5 animate-spin" /> : <div className="flex items-center justify-center gap-2"><span>Generar Otro Código</span><RefreshCw className="size-4" /></div>}
                    </Button>
                  </motion.div>
                )}

                {qpStep === 'linked' && (
                  <motion.div key="qp-linked" initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="flex flex-col items-center gap-6 py-8">
                    <div className="relative">
                      <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 15 }}
                        className="size-24 rounded-[2.5rem] bg-emerald-500/10 flex items-center justify-center text-emerald-500 shadow-inner">
                        <CheckCircle2 className="size-12" />
                      </motion.div>
                      <div className="absolute inset-0 rounded-[2.5rem] bg-emerald-500 animate-ping opacity-10" />
                    </div>
                    <div className="text-center space-y-2">
                      <h2 className="text-2xl font-black uppercase tracking-tight italic">¡Conectado!</h2>
                      <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40">Abriendo tu palomar...</p>
                    </div>
                    <div className="win11-spinner" />
                  </motion.div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
        )}

        {/* Footer */}
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 0.3 }} transition={{ delay: 0.5 }} className="text-center mt-10 space-y-2">
          <div className="flex items-center justify-center gap-2">
            <ShieldCheck className="size-3" />
            <span className="text-[8px] font-black uppercase tracking-[0.4em]">Ecosistema PalomaGest Prime</span>
          </div>
          {/* FIX (auditoría M-1): versión hardcodeada v3.5.0 → APP_VERSION real */}
          <p className="text-[7px] font-bold text-muted-foreground uppercase tracking-[0.2em]">v{APP_VERSION} · Web + PWA · Architected in Cuba</p>
        </motion.div>
      </div>
    </motion.div>
  );
}
