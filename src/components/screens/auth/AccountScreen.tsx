// ============================================
// ACCOUNT SCREEN "CREAR CUENTA" - PalomaGest (v4.0.0)
// Paso 1 del onboarding: PRIMERO se crea la cuenta, DESPUÉS se
// configura el palomar. Tres vías de creación:
//
//   1. Telegram (dentro de la MiniApp): cuenta automática vía initData
//      → transición directa a "Configurar Palomar".
//   2. Correo + contraseña (navegador, PWA, APK, Telegram).
//   3. Continuar con Google (GIS, si hay client ID).
//
// El enlace "¿Ya tienes cuenta?" lleva a la pantalla de login web
// (que además ofrece entrar con código de Telegram).
//
// Sustituye a la antigua RegisterScreen, que pedía datos del palomar
// antes de existir la cuenta y moría con "Acceso denegado" fuera
// de Telegram.
// ============================================
'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Mail, Lock, User, Plus, ChevronRight, Loader2, ShieldCheck,
  Send, ArrowLeft, CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAppStore } from '@/store/app-store';
import { useAuth } from '@/components/providers/AuthProvider';
import { useTelegram } from '@/components/providers/TelegramProvider';
import { apiFetch } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { postAuthScreen } from '@/lib/flow';
import { GoogleSignInButton } from './GoogleSignInButton';

const staggerContainer = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.1, delayChildren: 0.15 } },
};

const staggerItem = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: 'easeOut' as const } },
};

export function AccountScreen() {
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [telegramDone, setTelegramDone] = useState(false);

  const { login } = useAuth();
  const { user: telegramUser, initData, isReady } = useTelegram();
  const navigate = useAppStore((s) => s.navigate);
  const setRegistered = useAppStore((s) => s.setRegistered);
  const setTipsCompleted = useAppStore((s) => s.setTipsCompleted);
  const setUserData = useAppStore((s) => s.setUserData);

  // En Telegram: el usuario YA está autenticado por initData; crear/verificar
  // la cuenta contra el backend y saltar a "Configurar Palomar" (o dashboard
  // si ya tenía palomar). Se ejecuta una sola vez (ref).
  const autoAuthRef = useRef(false);
  useEffect(() => {
    if (!isReady || !initData || autoAuthRef.current || telegramDone) return;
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
          setError(data.error || 'No se pudo verificar tu cuenta de Telegram');
        }
      } catch {
        setError('Error de conexión. Reintentando al recargar.');
      } finally {
        setSubmitting(false);
      }
    })();
  }, [isReady, initData, telegramDone, telegramUser, navigate, setRegistered, setTipsCompleted, setUserData]);

  // ============================================
  // Registro con correo (funciona en todas las plataformas)
  // ============================================
  const handleEmailRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regEmail.trim() || !regEmail.includes('@')) { setError('Email válido requerido'); return; }
    if (!regPassword || regPassword.length < 6) { setError('La contraseña debe tener al menos 6 caracteres'); return; }
    if (!regUsername.trim()) { setError('Nombre de usuario requerido'); return; }
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch('/api/auth/email/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: regEmail.trim(), password: regPassword, username: regUsername.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        login(data.token, data.user);
        setRegistered(true);
        setTipsCompleted(true);
        setUserData({ username: data.user.username, loftName: data.user.loftName, loftPhoto: null, location: data.user.location });
        haptic.success();
        navigate('loft-setup'); // Cuenta creada → configurar el palomar
      } else {
        setError(data.error || 'Error al crear la cuenta');
      }
    } catch {
      setError('Error de conexión crítica.');
    } finally {
      setSubmitting(false);
    }
  };

  const isValid = regEmail.trim().includes('@') && regPassword.length >= 6 && regUsername.trim().length > 0;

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
          <div className="inline-flex items-center justify-center size-20 rounded-[2.2rem] bg-gradient-to-br from-primary to-secondary p-1 mb-6 shadow-2xl shadow-primary/20">
            <img src="/icons/icon-512.png" alt="PalomaGest" className="size-full rounded-[2rem] object-cover border border-white/20" draggable={false} />
          </div>
          <h1 className="text-3xl font-black tracking-tighter uppercase leading-none">
            Crear Cuenta
          </h1>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-50 mt-3">
            Paso 1 de 2 • Tu Identidad
          </p>
        </motion.div>

        {/* Telegram: verificación automática en curso */}
        {isReady && initData ? (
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
                  : 'Detectamos la app dentro de Telegram; crearemos tu cuenta automáticamente.'}
              </p>
            </div>
            {submitting && <Loader2 className="size-6 animate-spin mx-auto text-primary" />}
            {error && (
              <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-[10px] font-bold text-center uppercase tracking-widest">
                {error}
              </div>
            )}
          </motion.div>
        ) : (
          <motion.form
            variants={staggerItem}
            onSubmit={handleEmailRegister}
            className="w-full glass-card p-8 rounded-[3rem] space-y-5 shadow-2xl border-white/10"
          >
            {/* Campos */}
            <div className="space-y-5">
              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Tu Identidad <span className="text-primary">*</span></Label>
                <div className="relative group">
                  <User className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                  <Input
                    placeholder="Nombre de Usuario"
                    required
                    className="h-14 pl-12 rounded-2xl bg-background/50 border-none shadow-sm font-bold"
                    value={regUsername} onChange={e => setRegUsername(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Correo Electrónico <span className="text-primary">*</span></Label>
                <div className="relative group">
                  <Mail className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                  <Input
                    type="email"
                    inputMode="email"
                    placeholder="tucorreo@ejemplo.com"
                    required
                    className="h-14 pl-12 rounded-2xl bg-background/50 border-none shadow-sm font-bold"
                    value={regEmail} onChange={e => setRegEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Contraseña <span className="text-primary">*</span></Label>
                <div className="relative group">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                  <Input
                    type="password"
                    placeholder="Mínimo 6 caracteres"
                    required
                    className="h-14 pl-12 rounded-2xl bg-background/50 border-none shadow-sm font-bold"
                    value={regPassword} onChange={e => setRegPassword(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {error && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-3 rounded-xl bg-destructive/10 text-destructive text-[10px] font-bold text-center uppercase tracking-widest">
                {error}
              </motion.div>
            )}

            <Button
              type="submit"
              disabled={!isValid || submitting}
              className="w-full h-16 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-[0.2em] shadow-xl shadow-primary/20 group"
            >
              {submitting ? <Loader2 className="size-5 animate-spin" /> : (
                <div className="flex items-center justify-center gap-2">
                  <span>Crear Cuenta</span>
                  <ChevronRight className="size-5 group-hover:translate-x-1 transition-transform" />
                </div>
              )}
            </Button>

            {/* Separador */}
            <div className="flex items-center gap-3 pt-1">
              <div className="flex-1 h-px bg-white/10" />
              <span className="text-[9px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-40">o</span>
              <div className="flex-1 h-px bg-white/10" />
            </div>

            {/* Google (feature dormante sin client ID) — el botón decide
                post-login si falta configurar el palomar (postAuthScreen) */}
            <GoogleSignInButton onError={setError} />

            {/* Info: cuenta vía Telegram */}
            <div className="flex items-start gap-3 p-3 rounded-2xl bg-primary/5 border border-primary/10">
              <Send className="size-4 text-primary shrink-0 mt-0.5" />
              <p className="text-[9px] font-bold text-muted-foreground leading-relaxed">
                ¿Prefieres Telegram? Abre el bot de PalomaGest desde la app de Telegram y tu cuenta se crea sola al entrar.
              </p>
            </div>
          </motion.form>
        )}

        {/* Ya tengo cuenta */}
        <motion.button
          variants={staggerItem}
          onClick={() => navigate('desktop-login')}
          className="mt-6 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground hover:text-primary transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          ¿Ya tienes cuenta? Inicia sesión
        </motion.button>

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
