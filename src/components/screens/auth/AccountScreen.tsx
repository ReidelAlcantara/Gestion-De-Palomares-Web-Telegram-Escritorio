// ============================================
// ACCOUNT SCREEN "CREAR CUENTA" - PalomaGest (v4.6.0)
// Paso 1 del onboarding: PRIMERO se crea la cuenta, DESPUÉS se
// configura el palomar. Vías de creación (auth EXCLUSIVA por
// plataforma, v4.6.0):
//
//   1. Telegram (dentro de la MiniApp): initData tras el tap
//      explícito «Continuar con Telegram» (único método del canal).
//   2. Web / PWA / APK: «Continuar con Google» (Gmail, GIS modo
//      redirect, si hay client ID) o «Continuar con Telegram»
//      (código confirmado en el bot — lleva a la pantalla de acceso
//      y auto-inicia el flujo).
//   3. QvaPay (mini-app, F3): UN solo botón "Continuar con QvaPay"
//      (directriz oficial: sin formularios ni contraseñas dentro del
//      contenedor — ningún otro método de login se ofrece ahí).
//
// v4.2.0: ELIMINADO el registro con correo+contraseña (básico y sin
// verificación). En web, la cuenta se crea con Google o Telegram.
//
// El enlace "¿Ya tienes cuenta?" lleva a la pantalla de login web.
// ============================================
'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Loader2, ShieldCheck,
  Send, ArrowLeft, CheckCircle2, Plus,
} from 'lucide-react';
import { useAppStore } from '@/store/app-store';
import { useAuth } from '@/components/providers/AuthProvider';
import { useTelegram } from '@/components/providers/TelegramProvider';
import { useQvaPay } from '@/components/providers/QvaPayProvider';
import { apiFetch } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { postAuthScreen } from '@/lib/flow';
import {
  setTelegramIdentityChoice,
  clearTelegramIdentityChoice,
} from '@/lib/telegram-identity';
import { useTelegramIdentityChoice } from '@/components/hooks/useTelegramIdentity';
import { GoogleSignInButton } from './GoogleSignInButton';
import { QvaPayLoginCard } from './QvaPayLoginCard';

const staggerContainer = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.1, delayChildren: 0.15 } },
};

const staggerItem = {
  hidden: { opacity: 0, y: 20 },
  show: { y: 0, opacity: 1, transition: { duration: 0.5, ease: 'easeOut' as const } },
};

/** Flag que auto-inicia el flujo Telegram al llegar al login web. */
const START_TELEGRAM_KEY = 'palomagest-start-telegram-login';

export function AccountScreen() {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [telegramDone, setTelegramDone] = useState(false);

  // F6→v4.6.0: elección del canal Telegram ('telegram' autentica aquí
  // con initData; 'logged-out'/null muestran el botón único — el
  // auto-login silencioso se retiró: el usuario decide entrar con su
  // cuenta de Telegram). Reactivo: los taps escriben localStorage + evento.
  const identityChoice = useTelegramIdentityChoice();

  const { login } = useAuth();
  const { user: telegramUser, initData, isReady } = useTelegram();
  const { isQvaPay } = useQvaPay();
  const navigate = useAppStore((s) => s.navigate);
  const setRegistered = useAppStore((s) => s.setRegistered);
  const setTipsCompleted = useAppStore((s) => s.setTipsCompleted);
  const setUserData = useAppStore((s) => s.setUserData);

  // En Telegram (F6): SOLO tras el tap explícito «Continuar con
  // Telegram» (choice='telegram') se verifica la cuenta contra el
  // backend y se salta a "Configurar Palomar" (o dashboard si ya
  // tenía palomar). Se ejecuta una sola vez (ref).
  const autoAuthRef = useRef(false);
  useEffect(() => {
    if (!isReady || !initData || autoAuthRef.current || telegramDone) return;
    if (identityChoice !== 'telegram') return;
    autoAuthRef.current = true;
    (async () => {
      setSubmitting(true);
      setError(null);
      try {
        const res = await apiFetch('/api/auth/telegram', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ initData }),
        });
        const data = await res.json();
        if (res.ok) {
          // B3 (plan fase 1): el tap explícito en la pantalla de elección
          // usa la MISMA ruta legacy /api/auth/telegram (upsert sin sesión)
          // — el arranque del AuthProvider ya habrá canjeado initData→
          // cookie en la mayoría de las entradas; esta llamada solo
          // garantiza la fila del usuario y refleja el perfil en el
          // store. login(null, …) persiste el usuario sin contaminar
          // localStorage con un token inexistente (2026-11-14).
          login(null, data.user);
          setRegistered(true);
          setTipsCompleted(Boolean(data.user?.tipsCompleted));
          setUserData({
            username: data.user?.username ?? telegramUser?.username ?? '',
            loftName: data.user?.loftName ?? null,
            loftPhoto: data.user?.loftPhoto ?? null,
            location: data.user?.location ?? null,
          });
          haptic.success();
          setTelegramDone(true);
          navigate(postAuthScreen(data.user));
        } else {
          // v4.8.1: la ruta devuelve `reason` (enum sin PII) — guía
          // distinta según la causa del rechazo:
          //   expired: Telegram mantiene el webview vivo en segundo
          //     plano y su initData envejece; reabrir «desde el bot»
          //     NO la renueva: hay que cerrar la mini-app del todo (✕).
          //   invalid-signature: la mini-app se abrió desde un bot
          //     cuyo token no está configurado — lo arregla el admin.
          if (data.reason === 'expired') {
            setError(
              'Tu sesión de Telegram quedó guardada de hace días: cierra la mini-app por completo ' +
              '(botón ✕, no solo minimizarla), vuelve a abrirla desde el bot e inténtalo otra vez.'
            );
          } else if (data.reason === 'invalid-signature') {
            setError(
              'La mini-app se abrió desde un bot que no coincide con el configurado. ' +
              'Avísanos para reconfigurarlo y podrás entrar.'
            );
          } else {
            setError(data.error || 'No se pudo verificar tu cuenta de Telegram');
          }
        }
      } catch {
        setError('Error de conexión. Reintentando al recargar.');
      } finally {
        setSubmitting(false);
      }
    })();
  }, [isReady, initData, telegramDone, identityChoice, telegramUser, login, navigate, setRegistered, setTipsCompleted, setUserData]);

  /** Web/APK: «Continuar con Telegram» → login web con el flujo del bot. */
  const handleTelegramWebLogin = () => {
    try {
      sessionStorage.setItem(START_TELEGRAM_KEY, '1');
    } catch {
      /* sin sessionStorage: el usuario pulsa el botón allí */
    }
    navigate('desktop-login');
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="min-h-screen bg-background flex flex-col p-6 relative overflow-hidden"
    >
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      <div className="absolute top-0 right-0 size-80 bg-primary/10 rounded-full blur-[50px] -mr-40 -mt-40" />
      <div className="absolute bottom-0 left-0 size-80 bg-secondary/10 rounded-full blur-[50px] -ml-40 -mb-40" />

      <motion.div
        variants={staggerContainer} initial="hidden" animate="show"
        className="flex-1 flex flex-col items-center justify-center max-w-sm mx-auto w-full relative z-10 py-10"
      >
        {/* Logo + título */}
        <motion.div variants={staggerItem} className="text-center mb-8">
          <div className="inline-flex items-center justify-center size-20 rounded-full bg-gradient-to-br from-primary to-secondary p-1 mb-6 shadow-2xl shadow-primary/20">
            <img src="/icons/icon-512.png" alt="PalomaGest" className="size-full rounded-full object-cover border border-white/20" draggable={false} />
          </div>
          <h1 className="text-3xl font-black tracking-tighter uppercase leading-none">
            Crear Cuenta
          </h1>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-50 mt-3">
            Paso 1 de 2 • Tu Identidad
          </p>
        </motion.div>

        {/* Mini-app QvaPay (F3): UN solo botón — directriz oficial de
            la plataforma (sin formularios, sin otros métodos de login) */}
        {isQvaPay ? (
          <motion.div variants={staggerItem} className="w-full">
            <QvaPayLoginCard />
          </motion.div>
        ) : isReady && initData ? (
          identityChoice === 'telegram' || telegramDone ? (
          <motion.div variants={staggerItem} className="w-full glass-card p-8 rounded-[3rem] text-center space-y-5 shadow-2xl border-white/10">
            <div className="inline-flex items-center justify-center size-16 rounded-2xl bg-primary/10 text-primary">
              <Send className="size-7" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-black uppercase tracking-tight">
                {telegramDone ? '¡Cuenta lista!' : 'Verificando Telegram…'}
              </h2>
              <p className="text-[10px] font-bold text-muted-foreground leading-relaxed">
                {telegramDone
                  ? 'Tu cuenta existe. Continuando…'
                  : 'Creando/verificando tu cuenta de Telegram…'}
              </p>
            </div>
            {submitting && <Loader2 className="size-6 animate-spin mx-auto text-primary" />}
            {error && (
              <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-[10px] font-bold text-center uppercase tracking-widest">
                {error}
              </div>
            )}
            {/* Error de verificación: dejar volver al botón */}
            {error && !submitting && !telegramDone && (
              <button onClick={() => { clearTelegramIdentityChoice(); setError(null); autoAuthRef.current = false; }}
                className="text-[9px] font-black uppercase tracking-widest text-muted-foreground hover:text-foreground flex items-center gap-1 mx-auto">
                <ArrowLeft className="size-3" /> Volver
              </button>
            )}
          </motion.div>
          ) : (
          /* v4.6.0: mini-app de Telegram — UN solo método: la identidad
             de Telegram (initData tras el tap explícito). */
          <motion.div variants={staggerItem} className="w-full glass-card p-8 rounded-[3rem] space-y-5 shadow-2xl border-white/10">
            <div className="text-center space-y-2">
              <h2 className="text-xl font-black uppercase tracking-tight">Tu Identidad</h2>
              <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest opacity-40 leading-relaxed">
                Entras con tu cuenta de Telegram, sin contraseñas.
              </p>
            </div>

            <motion.button
              whileTap={{ scale: 0.98 }}
              onClick={() => { haptic.tick(); setTelegramIdentityChoice('telegram'); }}
              disabled={submitting}
              className="w-full p-4 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white shadow-xl flex items-center gap-3 group disabled:opacity-50"
            >
              <div className="size-10 rounded-xl bg-white/10 flex items-center justify-center group-hover:scale-110 transition-transform">
                <Send className="size-5 text-white" />
              </div>
              <div className="text-left flex-1">
                <p className="text-sm font-black uppercase tracking-tight">Continuar con Telegram</p>
                <p className="text-[9px] font-bold text-white/60 uppercase">Verificación instantánea y segura</p>
              </div>
            </motion.button>

            {error && (
              <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-[10px] font-bold text-center uppercase tracking-widest">
                {error}
              </div>
            )}
          </motion.div>
          )
        ) : (
          <motion.div
            variants={staggerItem}
            className="w-full glass-card p-8 rounded-[3rem] space-y-5 shadow-2xl border-white/10"
          >
            {/* Google (Gmail) — vía principal de creación en web (modo
                redirect: el botón decide post-login si falta configurar
                el palomar) */}
            <div className="text-center space-y-1">
              <h2 className="text-lg font-black uppercase tracking-tight">Con Google</h2>
              <p className="text-[10px] font-bold text-muted-foreground leading-relaxed">
                Un toque y tu identidad queda verificada. Sin contraseñas.
              </p>
            </div>

            <GoogleSignInButton onError={setError} />

            {/* Continuar con Telegram (v4.6.0): login web por código
                confirmado en el bot */}
            <div className="flex items-center gap-3 py-1">
              <div className="h-px flex-1 bg-border/50" />
              <span className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-40">o</span>
              <div className="h-px flex-1 bg-border/50" />
            </div>

            <motion.button
              whileTap={{ scale: 0.98 }}
              onClick={() => { haptic.tick(); handleTelegramWebLogin(); }}
              className="w-full p-4 rounded-2xl glass-card border-2 border-transparent hover:border-primary/30 transition-all flex items-center gap-3 group"
            >
              <div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center group-hover:scale-110 transition-transform">
                <Send className="size-5 text-primary" />
              </div>
              <div className="text-left flex-1">
                <p className="text-sm font-black uppercase tracking-tight">Continuar con Telegram</p>
                <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-50">Confirma un código en el bot</p>
              </div>
            </motion.button>

            {error && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-3 rounded-xl bg-destructive/10 text-destructive text-[10px] font-bold text-center uppercase tracking-widest">
                {error}
              </motion.div>
            )}

            <div className="flex items-center justify-center gap-2 pt-1 text-muted-foreground/40">
              <Plus className="size-3" />
              <span className="text-[9px] font-black uppercase tracking-[0.3em]">Gratis para empezar</span>
            </div>
          </motion.div>
        )}

        {/* Ya tengo cuenta (oculto en la mini-app: el login es el mismo
            botón de QvaPay — no hay pantalla de login distinta) */}
        {!isQvaPay && (
          <motion.button
            variants={staggerItem}
            onClick={() => navigate('desktop-login')}
            className="mt-6 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground hover:text-primary transition-colors"
          >
            <ArrowLeft className="size-3.5" />
            ¿Ya tienes cuenta? Inicia sesión
          </motion.button>
        )}

        {/* Pasos del flujo */}
        <motion.div variants={staggerItem} className="mt-8 flex items-center gap-2 opacity-40">
          {[CheckCircle2, Plus, ShieldCheck].map((Icon, i) => (
            <div key={i} className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full ${i === 0 ? 'bg-primary/15 text-primary' : 'bg-muted/30 text-muted-foreground'}`}>
              <Icon className="size-3" />
              <span className="text-[8px] font-black uppercase tracking-widest">
                {i === 0 ? 'Cuenta' : i === 1 ? 'Palomar' : 'Datos'}
              </span>
            </div>
          ))}
        </motion.div>
      </motion.div>
    </motion.div>
  );
}
