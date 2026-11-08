// ============================================
// WEB LOGIN SCREEN - PalomaGest (v4.2.0)
// Pantalla de inicio de sesión con 2 opciones:
// 1. Telegram ID + código 6 dígitos
// 2. Continuar con Google (GIS en modo redirect —
//    NEXT_PUBLIC_GOOGLE_CLIENT_ID requerido en build)
//
// v4.2.0: ELIMINADO el acceso por email+contraseña (registro básico
// sin verificación). Solo Telegram y Google. Las cuentas creadas
// antes con correo entran con Google usando el MISMO correo: el
// flujo vincula la cuenta automáticamente y conserva los datos.
// El error del callback de Google (si lo hubo) llega por
// sessionStorage y se muestra aquí.
// ============================================
'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Send, KeyRound, ArrowLeft, Globe, Loader2, CheckCircle2, ShieldCheck, Plus } from 'lucide-react';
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

type LoginMethod = 'select' | 'telegram';
type TelegramStep = 'telegram-id' | 'verify-code' | 'success';

export function WebLoginScreen() {
  const [method, setMethod] = useState<LoginMethod>('select');

  // Telegram state
  const [tgStep, setTgStep] = useState<TelegramStep>('telegram-id');
  const [telegramId, setTelegramId] = useState('');
  const [code, setCode] = useState('');
  const [tgUsername, setTgUsername] = useState('');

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
        login(data.token, data.user);
        setRegistered(true);
        // FIX (auditoría B-1): `|| true` comía cualquier false — el flag
        // debe reflejar el estado real del servidor
        setTipsCompleted(Boolean(data.user.tipsCompleted));
        setUserData({ username: data.user.username, loftName: data.user.loftName, loftPhoto: data.user.loftPhoto, location: data.user.location });
        haptic.success();
        setTgStep('success');
        // v4.0.0: sin palomar configurado → paso 2 antes del dashboard
        setTimeout(() => navigate(postAuthScreen(data.user)), 1500);
      } else setError(data.error || 'Código inválido');
    } catch { setError('Error de conexión'); }
    finally { setIsLoading(false); }
  };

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
