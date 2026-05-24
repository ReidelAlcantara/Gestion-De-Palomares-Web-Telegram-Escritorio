// ============================================
// DESKTOP LOGIN SCREEN - PalomaGest
// Pantalla de inicio de sesión para la app de escritorio.
// Flujo de autenticación:
// 1. El usuario ingresa su Telegram ID
// 2. Se envía un código de 6 dígitos al bot de Telegram
// 3. El usuario ingresa el código recibido
// 4. Se valida y se crea sesión JWT
//
// Diseño premium con glassmorphism y animaciones
// acorde al estilo visual de PalomaGest
// ============================================
'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bird, Send, KeyRound, ArrowLeft, Monitor, Loader2, CheckCircle2, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useAppStore } from '@/store/app-store';
import { apiFetch } from '@/lib/api';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';

// ============================================
// Estados del flujo de login
// ============================================
type LoginStep = 'telegram-id' | 'verify-code' | 'success';

export function DesktopLoginScreen() {
  const [step, setStep] = useState<LoginStep>('telegram-id');
  const [telegramId, setTelegramId] = useState('');
  const [code, setCode] = useState('');
  const [username, setUsername] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useAppStore((s) => s.navigate);
  const setRegistered = useAppStore((s) => s.setRegistered);
  const setTipsCompleted = useAppStore((s) => s.setTipsCompleted);
  const setUserData = useAppStore((s) => s.setUserData);

  // ============================================
  // Paso 1: Solicitar código de verificación
  // ============================================
  const handleRequestCode = async () => {
    if (!telegramId.trim()) {
      setError('Ingresa tu ID de Telegram');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      const res = await apiFetch('/api/auth/desktop/request-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramId: telegramId.trim() }),
      });

      const data = await res.json();

      if (res.ok) {
        setUsername(data.username || '');
        setStep('verify-code');
      } else {
        setError(data.error || 'Error al enviar el código');
      }
    } catch {
      setError('Error de conexión. Verifica tu Internet.');
    } finally {
      setIsLoading(false);
    }
  };

  // ============================================
  // Paso 2: Verificar código y crear sesión
  // ============================================
  const handleVerifyCode = async () => {
    if (!code.trim() || code.length !== 6) {
      setError('Ingresa el código de 6 dígitos');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      const res = await apiFetch('/api/auth/desktop/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramId: telegramId.trim(), code: code.trim() }),
      });

      const data = await res.json();

      if (res.ok) {
        // Guardar sesión
        login(data.token, data.user);

        // Actualizar estado de Zustand
        setRegistered(true);
        setTipsCompleted(data.user.tipsCompleted || true);
        setUserData({
          username: data.user.username,
          loftName: data.user.loftName,
          loftPhoto: data.user.loftPhoto,
          location: data.user.location,
        });

        setStep('success');

        // Navegar al dashboard después de la animación
        setTimeout(() => {
          navigate('dashboard');
        }, 1500);
      } else {
        setError(data.error || 'Código inválido');
      }
    } catch {
      setError('Error de conexión. Verifica tu Internet.');
    } finally {
      setIsLoading(false);
    }
  };

  // ============================================
  // Render
  // ============================================
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="min-h-screen bg-background flex flex-col items-center justify-center p-6 relative overflow-hidden"
    >
      {/* Dynamic Background Elements */}
      <div className="absolute top-0 right-0 size-80 bg-primary/10 rounded-full blur-[50px] -mr-40 -mt-40" />
      <div className="absolute bottom-0 left-0 size-80 bg-secondary/10 rounded-full blur-[50px] -ml-40 -mb-40" />
 
      <div className="relative z-10 w-full max-w-sm flex flex-col items-center">
        {/* Animated Brand Mark from Splash */}
        <motion.div
          initial={{ y: -20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="flex flex-col items-center gap-6 mb-12"
        >
          <div className="relative">
            {/* Pulse Rings */}
            {[1, 2].map((i) => (
              <motion.div
                key={i}
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: [1, 1.8], opacity: [0.3, 0] }}
                transition={{ duration: 3, repeat: Infinity, delay: i * 1.5, ease: "easeOut" }}
                className="absolute inset-0 rounded-2xl bg-primary/20"
              />
            ))}
            <div className="relative size-20 flex items-center justify-center rounded-[2.2rem] bg-gradient-to-br from-primary via-primary/90 to-secondary p-1 shadow-2xl shadow-primary/20">
               <div className="size-full rounded-[2rem] bg-background/20 backdrop-blur-sm flex items-center justify-center border border-white/20 text-white">
                  <Bird className="size-10" strokeWidth={1} />
               </div>
            </div>
          </div>
          
          <div className="text-center">
            <h1 className="text-3xl font-black tracking-[-0.05em] uppercase leading-none italic">
              Paloma<span className="text-primary italic">Gest</span>
            </h1>
            <p className="text-[10px] font-black uppercase tracking-[0.4em] text-muted-foreground opacity-50 mt-2">
              Escritorio Prime
            </p>
          </div>
        </motion.div>
 
        {/* Card de login con glassmorphism premium */}
        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.2 }}
          className="w-full glass-card p-8 rounded-[3rem] shadow-2xl border-white/10"
        >
          <AnimatePresence mode="wait">
            {/* ============================================ */}
            {/* PASO 1: Ingresar Telegram ID */}
            {/* ============================================ */}
            {step === 'telegram-id' && (
              <motion.div
                key="telegram-id"
                initial={{ x: 20, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: -20, opacity: 0 }}
                className="space-y-6"
              >
                <div className="text-center space-y-2">
                  <h2 className="text-xl font-black uppercase tracking-tight">Acceso Seguro</h2>
                  <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40 leading-relaxed">
                    Ingresa tu ID de Telegram para vincular tu terminal inteligente.
                  </p>
                </div>
 
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">ID de Telegram</Label>
                    <div className="relative group">
                       <Monitor className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                       <input
                          type="text"
                          inputMode="numeric"
                          placeholder="Ej: 123456789"
                          value={telegramId}
                          onChange={(e) => {
                            setTelegramId(e.target.value.replace(/\D/g, ''));
                            setError('');
                          }}
                          onKeyDown={(e) => e.key === 'Enter' && handleRequestCode()}
                          className="w-full h-14 pl-12 pr-4 rounded-2xl bg-background/50 border-none shadow-sm font-bold text-base focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
                          autoFocus
                       />
                    </div>
                  </div>
 
                  <div className="p-4 rounded-2xl bg-primary/5 border border-primary/10">
                     <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest leading-relaxed">
                       💡 Envía <code className="bg-primary/10 px-1 rounded text-primary">/start</code> al bot <code className="bg-primary/10 px-1 rounded text-primary">@userinfobot</code> para obtener tu ID.
                     </p>
                  </div>
 
                  {error && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-3 rounded-xl bg-destructive/10 text-destructive text-[10px] font-bold text-center uppercase tracking-widest">
                       {error}
                    </motion.div>
                  )}
 
                  <Button
                    onClick={handleRequestCode}
                    disabled={isLoading || !telegramId.trim()}
                    className="w-full h-16 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-[0.2em] shadow-xl shadow-primary/20 group"
                  >
                    {isLoading ? (
                      <Loader2 className="size-5 animate-spin" />
                    ) : (
                      <div className="flex items-center justify-center gap-2">
                        <span>Generar Código</span>
                        <Send className="size-4 group-hover:translate-x-1 group-hover:-translate-y-1 transition-transform" />
                      </div>
                    )}
                  </Button>
                </div>
              </motion.div>
            )}
 
            {/* ============================================ */}
            {/* PASO 2: Ingresar código de verificación */}
            {/* ============================================ */}
            {step === 'verify-code' && (
              <motion.div
                key="verify-code"
                initial={{ x: 20, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: -20, opacity: 0 }}
                className="space-y-6"
              >
                <div className="text-center space-y-2">
                  <h2 className="text-xl font-black uppercase tracking-tight">Verificación</h2>
                  <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40 leading-relaxed">
                    {username ? `¡Hola ${username}! ` : ''}Revisa tu Telegram y escribe el código de 6 dígitos.
                  </p>
                </div>
 
                <div className="space-y-5">
                  <div className="space-y-2">
                    <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50 text-center block">Código Digital</Label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="000000"
                      maxLength={6}
                      value={code}
                      onChange={(e) => {
                        setCode(e.target.value.replace(/\D/g, ''));
                        setError('');
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && handleVerifyCode()}
                      className="w-full h-16 px-4 rounded-2xl bg-background/50 border-none shadow-sm text-center text-3xl font-black tracking-[0.3em] text-primary focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
                      autoFocus
                    />
                  </div>
 
                  {error && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-3 rounded-xl bg-destructive/10 text-destructive text-[10px] font-bold text-center uppercase tracking-widest">
                       {error}
                    </motion.div>
                  )}
 
                  <Button
                    onClick={handleVerifyCode}
                    disabled={isLoading || code.length !== 6}
                    className="w-full h-16 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-[0.2em] shadow-xl shadow-primary/20 group"
                  >
                    {isLoading ? (
                      <Loader2 className="size-5 animate-spin" />
                    ) : (
                      <div className="flex items-center justify-center gap-2">
                        <span>Vincular Cuenta</span>
                        <KeyRound className="size-4 group-hover:rotate-12 transition-transform" />
                      </div>
                    )}
                  </Button>
 
                  <div className="flex items-center justify-between px-2">
                    <button
                      onClick={() => { setStep('telegram-id'); setCode(''); setError(''); }}
                      className="text-[9px] font-black uppercase tracking-widest text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                    >
                      <ArrowLeft className="size-3" />
                      Volver
                    </button>
                    <button
                      onClick={() => { setCode(''); setError(''); handleRequestCode(); }}
                      disabled={isLoading}
                      className="text-[9px] font-black uppercase tracking-widest text-primary hover:opacity-70 transition-colors"
                    >
                      Reenviar
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
 
            {/* ============================================ */}
            {/* PASO 3: Éxito */}
            {/* ============================================ */}
            {step === 'success' && (
              <motion.div
                key="success"
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="flex flex-col items-center gap-6 py-8"
              >
                <div className="relative">
                   <motion.div
                     initial={{ scale: 0 }}
                     animate={{ scale: 1 }}
                     transition={{ type: 'spring', stiffness: 200, damping: 15 }}
                     className="size-24 rounded-[2.5rem] bg-emerald-500/10 flex items-center justify-center text-emerald-500 shadow-inner"
                   >
                     <CheckCircle2 className="size-12" />
                   </motion.div>
                   <div className="absolute inset-0 rounded-[2.5rem] bg-emerald-500 animate-ping opacity-10" />
                </div>
                <div className="text-center space-y-2">
                  <h2 className="text-2xl font-black uppercase tracking-tight italic">¡Vinculado!</h2>
                  <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40">
                    Sincronizando palomar de {username}...
                  </p>
                </div>
                <div className="win11-spinner" />
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
 
        {/* Footer */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.3 }}
          transition={{ delay: 0.5 }}
          className="text-center mt-10 space-y-2"
        >
          <div className="flex items-center justify-center gap-2">
             <ShieldCheck className="size-3" />
             <span className="text-[8px] font-black uppercase tracking-[0.4em]">Ecosistema PalomaGest Prime</span>
          </div>
          <p className="text-[7px] font-bold text-muted-foreground uppercase tracking-[0.2em]">
            v2.1 · Architected in Cuba
          </p>
        </motion.div>
      </div>
    </motion.div>
  );
}
