// ============================================
// WEB LOGIN SCREEN - PalomaGest (v5.0 / F6)
// ============================================
// Pantalla de inicio de sesión:
//
// - Web / PWA / APK: «Entrar con QvaPay» (código de vinculación
//   canjeado desde la mini-app de QvaPay — F5, patrón WhatsApp Web)
//   + «Continuar con Google» (GIS en modo redirect; requiere
//   NEXT_PUBLIC_GOOGLE_CLIENT_ID en build) + crear cuenta.
//
// - Mini-app de Telegram (F6, plan v1.1 §7-F6): elección de identidad
//   «Continuar con Telegram» / «Entrar con QvaPay». Telegram NO se
//   elimina: es un canal permanente (decisión del orquestador
//   2026-11-09) y QvaPay entra como segunda identidad. El botón
//   Telegram delega a AccountScreen (auto-auth por initData tras el
//   tap explícito); el botón QvaPay arranca aquí mismo el flujo de
//   código (se auto-inicia si la identidad QvaPay ya estaba elegida
//   y falta la sesión).
//
// - Mini-app QvaPay (F3): SOLO la tarjeta QvaPay (directriz oficial:
//   ningún otro método de login dentro del contenedor).
//
// v4.2.0: ELIMINADO el acceso por email+contraseña (registro básico
// sin verificación). Las cuentas creadas antes con correo entran con
// Google usando el MISMO correo: el flujo vincula la cuenta
// automáticamente y conserva los datos.
// F6: ELIMINADO el acceso de escritorio «Telegram ID + código de 6
// dígitos» junto con sus rutas API de códigos (la sesión web/apk NO
// cambia: sigue siendo el JWT de 30 días).
// El error del callback de Google (si lo hubo) llega por
// sessionStorage y se muestra aquí.
// ============================================
'use client';

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Loader2, CheckCircle2, ShieldCheck, Plus, Wallet, Smartphone, Clock, RefreshCw } from 'lucide-react';
import { useAuth, GOOGLE_ERROR_KEY } from '@/components/providers/AuthProvider';
import { useAppStore } from '@/store/app-store';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { haptic } from '@/lib/haptics';
import { postAuthScreen } from '@/lib/flow';
import { APP_VERSION } from '@/lib/version';
import { useQvaPay } from '@/components/providers/QvaPayProvider';
import {
  getTelegramIdentityChoice,
  setTelegramIdentityChoice,
} from '@/lib/telegram-identity';
import { GoogleSignInButton } from './GoogleSignInButton';
import { QvaPayLoginCard } from './QvaPayLoginCard';
import { TelegramIdentityChoice } from './TelegramIdentityChoice';

type LoginMethod = 'select' | 'qvapay';
type QvaPayLinkStep = 'waiting' | 'linked' | 'expired';

export function WebLoginScreen() {
  const [method, setMethod] = useState<LoginMethod>('select');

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
  const { login, platform } = useAuth();
  const { isQvaPay } = useQvaPay();
  const navigate = useAppStore((s) => s.navigate);
  const setRegistered = useAppStore((s) => s.setRegistered);
  const setTipsCompleted = useAppStore((s) => s.setTipsCompleted);
  const setUserData = useAppStore((s) => s.setUserData);

  // F6: la mini-app de Telegram elige identidad aquí (el canal se
  // mantiene; QvaPay es la segunda identidad, no el reemplazo).
  const isTelegramChannel = platform === 'telegram';

  // ============================================
  // Sesión común (QvaPay link): aplica el JWT de 30 días y salta al
  // onboarding o dashboard según la cuenta.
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
   *  la selección de método (en Telegram, a la pantalla de elección). */
  const cancelQvaPayLink = () => {
    setQpCode(null);
    setQpExpiresAt(null);
    setQpStep('waiting');
    setError('');
    setMethod('select');
    // F6: volver desde el flujo QvaPay en Telegram deja la elección
    // en suspenso ('logged-out'): la pantalla de elección decide.
    if (isTelegramChannel) setTelegramIdentityChoice('logged-out');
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

  // ============================================
  // F6: auto-inicio del vínculo QvaPay en la mini-app de Telegram
  // cuando la identidad QvaPay ya estaba elegida y falta la sesión
  // (redirect de AppShell o llegada desde la pantalla de elección).
  // El guard por método evita el doble arranque cuando el usuario
  // acaba de tocar el botón (que llama a startQvaPayLink él mismo).
  // setTimeout(0): el arranque pide código (setState) — fuera del
  // cuerpo síncrono del effect, como pide react-hooks.
  // ============================================
  const autoStartRef = useRef(false);
  useEffect(() => {
    if (autoStartRef.current || !isTelegramChannel) return;
    if (method !== 'select') return;
    if (getTelegramIdentityChoice() !== 'qvapay') return;
    autoStartRef.current = true;
    const timer = setTimeout(() => startQvaPayLink(), 0);
    return () => clearTimeout(timer);
  }, [isTelegramChannel, method]);

  // ============================================
  // Handlers de la elección de identidad (F6, canal Telegram)
  // ============================================
  const handleTelegramIdentity = () => {
    // La elección se recuerda; AccountScreen auto-autentica con
    // initData (ya sin auto-login silencioso) y sigue el onboarding.
    setTelegramIdentityChoice('telegram');
    navigate('register');
  };

  const handleQvaPayIdentity = () => {
    setTelegramIdentityChoice('qvapay');
    startQvaPayLink();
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
            <div className="relative size-20 rounded-[2.2rem] p-1 shadow-2xl shadow-primary/20 bg-gradient-to-br from-primary via-primary/90 to-secondary">
              <img src="/icons/icon-512.png" alt="PalomaGest" className="size-full rounded-[2rem] object-cover border border-white/20" draggable={false} />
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

                {/* F6 — Mini-app de Telegram: elección de identidad
                    (Telegram o QvaPay; el canal se mantiene) */}
                {isTelegramChannel && (
                  <TelegramIdentityChoice
                    onTelegram={handleTelegramIdentity}
                    onQvaPay={handleQvaPayIdentity}
                    disabled={isLoading}
                  />
                )}

                {/* Entrar con QvaPay (F5): vinculación por código canjeada
                    en la mini-app — mismo flujo en web, PWA y APK */}
                {!isTelegramChannel && (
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
                )}

                {/* Continuar con Google (solo si las credenciales están
                    configuradas en build: de lo contrario null = oculto) */}
                {!isTelegramChannel && process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID && (
                  <>
                    <div className="flex items-center gap-3 py-1">
                      <div className="h-px flex-1 bg-border/50" />
                      <span className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-40">o</span>
                      <div className="h-px flex-1 bg-border/50" />
                    </div>
                    <GoogleSignInButton onError={setError} />
                  </>
                )}

                {/* Crear cuenta → flujo Cuenta → Palomar (Google) */}
                <button onClick={() => { haptic.tick(); navigate('register'); setError(''); }}
                  className="w-full p-4 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white shadow-xl flex items-center gap-3 group"
                >
                  <div className="size-10 rounded-xl bg-white/10 flex items-center justify-center group-hover:rotate-90 transition-transform duration-300">
                    <Plus className="size-5 text-white" />
                  </div>
                  <div className="text-left flex-1">
                    <p className="text-sm font-black uppercase tracking-tight">Crear Cuenta</p>
                    <p className="text-[9px] font-bold text-white/60 uppercase">Con Google o QvaPay</p>
                  </div>
                </button>

                {/* v4.2.0: nota para cuentas creadas antes con correo */}
                {!isTelegramChannel && (
                  <div className="p-3 rounded-2xl bg-primary/5 border border-primary/10">
                    <p className="text-[9px] font-bold text-muted-foreground leading-relaxed">
                      ¿Tu cuenta era de correo? Entra con <span className="text-primary">Google usando el mismo correo</span> — tu palomar se vincula automáticamente.
                    </p>
                  </div>
                )}

                {isTelegramChannel && (
                  <div className="p-3 rounded-2xl bg-primary/5 border border-primary/10">
                    <p className="text-[9px] font-bold text-muted-foreground leading-relaxed">
                      ¿Primera vez? Al continuar se crea tu cuenta sola, con 30 días de prueba gratis.
                    </p>
                  </div>
                )}

                {error && <p className="text-[10px] font-bold text-destructive text-center uppercase tracking-widest">{error}</p>}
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
                          Ve a <span className="text-foreground">Configuración → Sistema → Vincular sesión</span>.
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
