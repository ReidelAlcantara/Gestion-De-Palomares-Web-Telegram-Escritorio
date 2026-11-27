// ============================================
// WEB LOGIN SCREEN - PalomaGest (v4.6.0 — auth exclusiva por plataforma)
// ============================================
// Pantalla de inicio de sesión. Cada plataforma ofrece SOLO sus
// métodos oficiales (directriz del dueño, v4.6.0):
//
// - Web / PWA / APK: «Continuar con Telegram» (login por código
//   confirmado en el bot — patrón WhatsApp Web, v4.6.0) y
//   «Continuar con Google» (GIS en modo redirect; requiere
//   NEXT_PUBLIC_GOOGLE_CLIENT_ID en build).
//
// - Mini-app de Telegram: SOLO «Continuar con Telegram» (initData tras
//   el tap explícito). La identidad QvaPay se RETIRÓ del canal.
//
// - Mini-app QvaPay: SOLO la tarjeta QvaPay (directriz oficial:
//   ningún otro método de login dentro del contenedor).
//
// El login web con QvaPay (qvapay-link, F5) se retiró en v4.6.0:
// QvaPay autentica únicamente dentro de su mini-app.
// El error del callback de Google (si lo hubo) llega por
// sessionStorage y se muestra aquí.
// ============================================
'use client';

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Loader2, CheckCircle2, ShieldCheck, Send, Smartphone, Clock, RefreshCw, ExternalLink } from 'lucide-react';
import { useAuth, GOOGLE_ERROR_KEY } from '@/components/providers/AuthProvider';
import { useAppStore } from '@/store/app-store';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { haptic } from '@/lib/haptics';
import { postAuthScreen } from '@/lib/flow';
import { APP_VERSION } from '@/lib/version';
import { useQvaPay } from '@/components/providers/QvaPayProvider';
import { setTelegramIdentityChoice } from '@/lib/telegram-identity';
import { GoogleSignInButton } from './GoogleSignInButton';
import { QvaPayLoginCard } from './QvaPayLoginCard';

type LoginMethod = 'select' | 'telegram';
type TelegramLinkStep = 'waiting' | 'linked' | 'expired';

/** Flag para auto-iniciar el flujo Telegram desde «Crear Cuenta» (web). */
const START_TELEGRAM_KEY = 'palomagest-start-telegram-login';

export function WebLoginScreen() {
  const [method, setMethod] = useState<LoginMethod>('select');

  // Telegram link state (v4.6.0): código + expiración + paso del flujo
  const [tgCode, setTgCode] = useState<string | null>(null);
  const [tgExpiresAt, setTgExpiresAt] = useState<number | null>(null);
  const [tgStep, setTgStep] = useState<TelegramLinkStep>('waiting');
  const [tgSecondsLeft, setTgSecondsLeft] = useState(0);
  const [tgDeepLink, setTgDeepLink] = useState<string | null>(null);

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
  const { login, platform } = useAuth();
  const { isQvaPay } = useQvaPay();
  const navigate = useAppStore((s) => s.navigate);
  const setRegistered = useAppStore((s) => s.setRegistered);
  const setTipsCompleted = useAppStore((s) => s.setTipsCompleted);
  const setUserData = useAppStore((s) => s.setUserData);

  const isTelegramChannel = platform === 'telegram';

  // ============================================
  // Sesión común (Telegram link / Google): aplica el JWT de 30 días
  // y salta al onboarding o dashboard según la cuenta.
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
  // Telegram link handlers (v4.6.0 — login web/APK con Telegram)
  // ============================================

  /** Pide un código nuevo al servidor y pasa a la vista de espera. */
  const startTelegramLink = async () => {
    setIsLoading(true); setError('');
    try {
      const res = await apiFetch('/api/auth/telegram-link/start', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setTgCode(data.code);
        setTgExpiresAt(new Date(data.expiresAt).getTime());
        setTgDeepLink(data.deepLink || null);
        setTgStep('waiting');
        setMethod('telegram');
        haptic.tick();
      } else setError(data.error || 'No se pudo generar el código');
    } catch { setError('Error de conexión'); }
    finally { setIsLoading(false); }
  };

  /** Cancela la espera: tgCode=null desmonta el polling y vuelve a
   *  la selección de método (en Telegram, al botón de identidad). */
  const cancelTelegramLink = () => {
    setTgCode(null);
    setTgExpiresAt(null);
    setTgDeepLink(null);
    setTgStep('waiting');
    setError('');
    setMethod('select');
    // En Telegram: la elección queda en suspenso ('logged-out')
    if (isTelegramChannel) setTelegramIdentityChoice('logged-out');
  };

  // Cuenta atrás visual del código (mm:ss). Se detiene al cambiar de
  // código (reenvío) o al salir de la vista.
  useEffect(() => {
    if (!tgExpiresAt) return;
    const tick = () => {
      const left = Math.max(0, Math.floor((tgExpiresAt - Date.now()) / 1000));
      setTgSecondsLeft(left);
      if (left === 0) setTgStep((step) => (step === 'waiting' ? 'expired' : step));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [tgExpiresAt]);

  // Polling ligero: GET /status cada 3.5 s mientras el código esté
  // vivo. ~171 llamadas en los 10 min de vida — lejos del límite
  // global (300/60 s): el flujo completo no lo dispara.
  useEffect(() => {
    if (!tgCode) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      if (stopped) return;
      try {
        const res = await apiFetch(`/api/auth/telegram-link/status?code=${tgCode}`);
        if (stopped) return;
        if (res.ok) {
          const data = await res.json();
          if (data.status === 'linked' && data.token && data.user) {
            setTgStep('linked');
            // Breve confirmación visual; luego la sesión se aplica y
            // el shell anima la transición al dashboard/onboarding
            setTimeout(() => applyWebSession(data.token, data.user), 600);
            return;
          }
          if (data.status === 'expired' || data.status === 'invalid') {
            setTgStep((step) => (step === 'waiting' ? 'expired' : step));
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
  }, [tgCode]);

  // Auto-inicio del flujo Telegram (llegada desde «Crear Cuenta» en
  // web/APK — AccountScreen marca el flag y navega aquí). El guard
  // por método evita el doble arranque cuando el usuario acaba de
  // tocar el botón (que llama a startTelegramLink él mismo).
  const autoStartRef = useRef(false);
  useEffect(() => {
    if (autoStartRef.current || isTelegramChannel || isQvaPay) return;
    if (method !== 'select') return;
    let flagged = false;
    try {
      flagged = sessionStorage.getItem(START_TELEGRAM_KEY) === '1';
      if (flagged) sessionStorage.removeItem(START_TELEGRAM_KEY);
    } catch {
      /* sin sessionStorage */
    }
    if (!flagged) return;
    autoStartRef.current = true;
    const timer = setTimeout(() => startTelegramLink(), 0);
    return () => clearTimeout(timer);
  }, [isTelegramChannel, isQvaPay, method]);

  // ============================================
  // Handler de la identidad Telegram (canal de la mini-app)
  // ============================================
  const handleTelegramIdentity = () => {
    // La elección se recuerda; AccountScreen auto-autentica con
    // initData (ya sin auto-login silencioso) y sigue el onboarding.
    setTelegramIdentityChoice('telegram');
    navigate('register');
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="login-split min-h-screen bg-background flex flex-col items-center justify-center p-6 relative overflow-hidden"
    >
      <div className="absolute top-0 right-0 size-80 bg-primary/10 rounded-full blur-[50px] -mr-40 -mt-40" />
      <div className="absolute bottom-0 left-0 size-80 bg-secondary/10 rounded-full blur-[50px] -ml-40 -mb-40" />

      <div className="relative z-10 w-full max-w-sm flex flex-col items-center">
        {/* Brand (panel izquier propio en escritorio — login-brand-panel) */}
        <motion.div initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="login-brand-panel flex flex-col items-center gap-6 mb-10">
          <div className="relative">
            {[1, 2].map((i) => (
              <motion.div key={i} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: [1, 1.8], opacity: [0.3, 0] }}
                transition={{ duration: 3, repeat: Infinity, delay: i * 1.5, ease: "easeOut" }}
                className="absolute inset-0 rounded-2xl bg-primary/20" />
            ))}
            {/* Icono oficial de la app — el mismo que la APK Android */}
            <div className="relative size-20 rounded-full p-1 shadow-2xl shadow-primary/20 bg-gradient-to-br from-primary via-primary/90 to-secondary">
              <img src="/icons/icon-512.png" alt="PalomaGest" className="size-full rounded-full object-cover border border-white/20" draggable={false} />
            </div>
          </div>
          <div className="text-center">
            <h1 className="text-3xl font-black tracking-[-0.05em] uppercase leading-none italic">Paloma<span className="text-primary italic">Gest</span></h1>
            <p className="text-[10px] font-black uppercase tracking-[0.4em] text-muted-foreground opacity-50 mt-2">Web Prime</p>
          </div>

          {/* Rediseño web (sesión 22): pitch del panel de marca — SOLO en
              escritorio (el CSS lo oculta en móvil/QvaPay/Telegram). */}
          <div className="login-brand-pitch hidden lg:flex flex-col gap-4">
            <p className="text-sm font-bold text-muted-foreground leading-relaxed">
              Tu palomar completo en una pantalla: palomas, cría, salud,
              capturas y estadísticas — con sincronización automática y
              sesión segura de 30 días.
            </p>
            <ul className="space-y-2.5">
              {[
                'Genealogía y reproducción al día',
                'Tratamientos médicos con recordatorios',
                'Estadísticas del palomar en tiempo real',
              ].map((line) => (
                <li key={line} className="flex items-center gap-2.5 text-[11px] font-bold uppercase tracking-wider text-foreground/80">
                  <CheckCircle2 className="size-4 text-primary shrink-0" />
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </motion.div>

        {/* Mini-app QvaPay (F3): la mini-app NO ofrece otros métodos
            de login (directriz oficial). Si alguien aterriza aquí
            dentro del contenedor, se muestra solo la tarjeta QvaPay. */}
        {isQvaPay ? (
          <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2 }} className="login-form-panel w-full">
            <QvaPayLoginCard />
          </motion.div>
        ) : (
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2 }}
          className="login-form-panel login-form-card w-full glass-card p-8 rounded-[3rem] shadow-2xl"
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

                {/* Mini-app de Telegram (v4.6.0): SOLO identidad Telegram */}
                {isTelegramChannel ? (
                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    onClick={() => { haptic.tick(); handleTelegramIdentity(); }}
                    disabled={isLoading}
                    className="w-full p-4 rounded-2xl glass-card border-2 border-transparent hover:border-primary/30 transition-all flex items-center gap-3 group disabled:opacity-50"
                  >
                    <div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center group-hover:scale-110 transition-transform">
                      <Send className="size-5 text-primary" />
                    </div>
                    <div className="text-left flex-1">
                      <p className="text-sm font-black uppercase tracking-tight">Continuar con Telegram</p>
                      <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-50">
                        Tu cuenta de Telegram, sin contraseñas
                      </p>
                    </div>
                  </motion.button>
                ) : (
                  <>
                    {/* Continuar con Telegram (v4.6.0): código confirmado
                        en el bot — mismo flujo en web, PWA y APK */}
                    <button onClick={() => { haptic.tick(); startTelegramLink(); }} disabled={isLoading}
                      className="w-full p-4 rounded-2xl glass-card border-2 border-transparent hover:border-primary/30 transition-all flex items-center gap-3 group disabled:opacity-50"
                    >
                      <div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center group-hover:scale-110 transition-transform">
                        {isLoading ? <Loader2 className="size-5 text-primary animate-spin" /> : <Send className="size-5 text-primary" />}
                      </div>
                      <div className="text-left flex-1">
                        <p className="text-sm font-black uppercase tracking-tight">Continuar con Telegram</p>
                        <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-50">Confirma un código en el bot</p>
                      </div>
                    </button>

                    {/* Continuar con Google (Gmail) — solo si las credenciales
                        están configuradas en build: de lo contrario null = oculto */}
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
                  </>
                )}

                {/* v4.2.0: nota para cuentas creadas antes con correo */}
                {!isTelegramChannel && (
                  <div className="p-3 rounded-2xl bg-primary/5 border border-primary/10">
                    <p className="text-[9px] font-bold text-muted-foreground leading-relaxed">
                      ¿Tu cuenta era de correo? Entra con <span className="text-primary">Google (Gmail) usando el mismo correo</span> — tu palomar se vincula automáticamente.
                    </p>
                  </div>
                )}

                {isTelegramChannel && (
                  <div className="p-3 rounded-2xl bg-primary/5 border border-primary/10">
                    <p className="text-[9px] font-bold text-muted-foreground leading-relaxed">
                      ¿Primera vez? Al continuar se crea tu cuenta sola, lista para usar.
                    </p>
                  </div>
                )}

                {error && <p className="text-[10px] font-bold text-destructive text-center uppercase tracking-widest">{error}</p>}
              </motion.div>
            )}

            {/* ============================================ */}
            {/* TELEGRAM LINK — CÓDIGO DE ACCESO (v4.6.0) */}
            {/* ============================================ */}
            {method === 'telegram' && (
              <motion.div key="telegram" initial={{ x: 20, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -20, opacity: 0 }} className="space-y-6">
                <button onClick={cancelTelegramLink} className="text-[9px] font-black uppercase tracking-widest text-muted-foreground hover:text-foreground flex items-center gap-1">
                  <ArrowLeft className="size-3" /> Volver
                </button>

                {tgStep === 'waiting' && (
                  <motion.div key="tg-waiting" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-5">
                    <div className="text-center space-y-2">
                      <h2 className="text-xl font-black uppercase tracking-tight">Continuar con Telegram</h2>
                      <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40 leading-relaxed">
                        Abre el bot de PalomaGest y confirma este código.
                      </p>
                    </div>

                    {/* Código grande + cuenta atrás */}
                    <div className="relative p-6 rounded-3xl bg-primary/5 border border-primary/20 text-center overflow-hidden">
                      <p className="text-4xl font-black tracking-[0.25em] text-primary select-all" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {tgCode}
                      </p>
                      <div className="flex items-center justify-center gap-1.5 mt-3">
                        <Loader2 className="size-3 text-primary animate-spin" />
                        <p className="text-[9px] font-black uppercase tracking-widest text-primary">
                          Esperando confirmación · {String(Math.floor(tgSecondsLeft / 60)).padStart(2, '0')}:{String(tgSecondsLeft % 60).padStart(2, '0')}
                        </p>
                      </div>
                      {/* Barra de vida del código */}
                      <div className="h-1 rounded-full bg-primary/10 overflow-hidden mt-4">
                        <div className="h-full bg-gradient-to-r from-primary to-secondary transition-all duration-1000 ease-linear"
                          style={{ width: `${Math.max(0, Math.min(100, (tgSecondsLeft / 600) * 100))}%` }} />
                      </div>
                    </div>

                    {/* Abrir Telegram (deep link del bot) */}
                    {tgDeepLink && (
                      <a href={tgDeepLink} target="_blank" rel="noopener noreferrer"
                        onClick={() => haptic.tick()}
                        className="w-full h-14 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-[0.2em] shadow-xl flex items-center justify-center gap-2">
                        <Send className="size-4" /> Abrir Telegram
                        <ExternalLink className="size-3 opacity-60" />
                      </a>
                    )}

                    {/* Instrucciones (móvil en la otra mano) */}
                    <div className="space-y-3 p-4 rounded-2xl bg-muted/10 border border-white/5">
                      <div className="flex items-start gap-3">
                        <div className="size-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 text-[10px] font-black">1</div>
                        <p className="text-[10px] font-bold text-muted-foreground leading-relaxed">
                          {tgDeepLink ? (
                            <>Pulsa <span className="text-primary font-black">Abrir Telegram</span> (o entra al bot desde la app de Telegram).</>
                          ) : (
                            <>En tu teléfono, abre <span className="text-primary font-black">Telegram</span> y busca el bot de <span className="text-foreground">PalomaGest</span>.</>
                          )}
                        </p>
                      </div>
                      <div className="flex items-start gap-3">
                        <div className="size-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 text-[10px] font-black">2</div>
                        <p className="text-[10px] font-bold text-muted-foreground leading-relaxed">
                          El bot te mostrará el código <span className="text-foreground font-black">{tgCode}</span>. Si coincide, pulsa <span className="text-primary font-black">✅ Conceder acceso</span>.
                        </p>
                      </div>
                      <div className="flex items-start gap-3">
                        <div className="size-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 text-[10px] font-black">3</div>
                        <p className="text-[10px] font-bold text-muted-foreground leading-relaxed">
                          Vuelve aquí: tu sesión empezará sola.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between px-2">
                      <p className="text-[8px] font-black uppercase tracking-[0.3em] text-muted-foreground/40 flex items-center gap-1">
                        <Smartphone className="size-3" /> No compartas el código
                      </p>
                      <button onClick={() => { setTgCode(null); startTelegramLink(); }} disabled={isLoading}
                        className="text-[9px] font-black uppercase tracking-widest text-primary hover:opacity-70 disabled:opacity-50">
                        Reenviar código
                      </button>
                    </div>
                  </motion.div>
                )}

                {tgStep === 'expired' && (
                  <motion.div key="tg-expired" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-5 text-center">
                    <div className="size-20 rounded-[2rem] bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto">
                      <Clock className="size-9" />
                    </div>
                    <div className="space-y-2">
                      <h2 className="text-xl font-black uppercase tracking-tight">Código Expirado</h2>
                      <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40 leading-relaxed">
                        Pasaron los 10 minutos. Genera uno nuevo y confírmalo en el bot.
                      </p>
                    </div>
                    <Button onClick={() => { setTgCode(null); startTelegramLink(); }} disabled={isLoading} className="w-full h-14 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-[0.2em] shadow-xl">
                      {isLoading ? <Loader2 className="size-5 animate-spin" /> : <div className="flex items-center justify-center gap-2"><span>Generar Otro Código</span><RefreshCw className="size-4" /></div>}
                    </Button>
                  </motion.div>
                )}

                {tgStep === 'linked' && (
                  <motion.div key="tg-linked" initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="flex flex-col items-center gap-6 py-8">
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
