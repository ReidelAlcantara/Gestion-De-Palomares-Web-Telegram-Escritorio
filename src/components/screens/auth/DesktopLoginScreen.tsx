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
import { Bird, Send, KeyRound, ArrowLeft, Monitor, Loader2, CheckCircle2 } from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useAppStore } from '@/store/app-store';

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
      const res = await fetch('/api/auth/desktop/request-code', {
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
      const res = await fetch('/api/auth/desktop/verify-code', {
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
      className="min-h-screen flex flex-col items-center justify-center p-6 relative overflow-hidden"
    >
      {/* Fondo decorativo */}
      <div className="absolute inset-0 animated-gradient-bg opacity-5" />

      <div className="relative z-10 w-full max-w-sm">
        {/* Logo y título */}
        <motion.div
          initial={{ y: -20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="flex flex-col items-center gap-4 mb-8"
        >
          <div className="relative size-16 flex items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-secondary shadow-lg">
            <Bird className="size-8 text-white" strokeWidth={1.5} />
          </div>
          <div className="text-center">
            <h1 className="text-2xl font-bold tracking-tight bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent">
              PalomaGest
            </h1>
            <div className="flex items-center gap-1.5 justify-center mt-1">
              <Monitor className="size-3.5 text-muted-foreground" />
              <p className="text-xs text-muted-foreground">
                Versión de Escritorio
              </p>
            </div>
          </div>
        </motion.div>

        {/* Card de login con glassmorphism */}
        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.2 }}
          className="rounded-2xl border border-border/50 bg-card/80 backdrop-blur-xl shadow-xl p-6"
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
                className="space-y-4"
              >
                <div className="text-center space-y-1">
                  <h2 className="text-lg font-semibold">Iniciar Sesión</h2>
                  <p className="text-sm text-muted-foreground">
                    Ingresa tu ID numérico de Telegram para recibir un código de verificación
                  </p>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="text-sm font-medium text-foreground mb-1.5 block">
                      ID de Telegram
                    </label>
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
                      className="w-full px-4 py-3 rounded-xl bg-background border border-border/50 text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-base"
                      autoFocus
                    />
                  </div>

                  <p className="text-xs text-muted-foreground/70">
                    💡 Puedes obtener tu ID enviando <code className="bg-muted px-1 rounded">/start</code> al bot <code className="bg-muted px-1 rounded">@userinfobot</code> en Telegram
                  </p>

                  {error && (
                    <motion.p
                      initial={{ opacity: 0, y: -5 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="text-sm text-destructive bg-destructive/10 p-2.5 rounded-lg"
                    >
                      {error}
                    </motion.p>
                  )}

                  <button
                    onClick={handleRequestCode}
                    disabled={isLoading || !telegramId.trim()}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-primary to-secondary text-white font-medium flex items-center justify-center gap-2 hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isLoading ? (
                      <Loader2 className="size-5 animate-spin" />
                    ) : (
                      <>
                        <Send className="size-4" />
                        Enviar Código
                      </>
                    )}
                  </button>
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
                className="space-y-4"
              >
                <div className="text-center space-y-1">
                  <h2 className="text-lg font-semibold">Código de Verificación</h2>
                  <p className="text-sm text-muted-foreground">
                    {username ? `¡Hola ${username}! ` : ''}Se ha enviado un código de 6 dígitos a tu Telegram
                  </p>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="text-sm font-medium text-foreground mb-1.5 block">
                      Código de 6 dígitos
                    </label>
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
                      className="w-full px-4 py-3 rounded-xl bg-background border border-border/50 text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-center text-2xl font-mono tracking-[0.5em]"
                      autoFocus
                    />
                  </div>

                  {error && (
                    <motion.p
                      initial={{ opacity: 0, y: -5 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="text-sm text-destructive bg-destructive/10 p-2.5 rounded-lg"
                    >
                      {error}
                    </motion.p>
                  )}

                  <button
                    onClick={handleVerifyCode}
                    disabled={isLoading || code.length !== 6}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-primary to-secondary text-white font-medium flex items-center justify-center gap-2 hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isLoading ? (
                      <Loader2 className="size-5 animate-spin" />
                    ) : (
                      <>
                        <KeyRound className="size-4" />
                        Verificar Código
                      </>
                    )}
                  </button>

                  <div className="flex items-center justify-between">
                    <button
                      onClick={() => { setStep('telegram-id'); setCode(''); setError(''); }}
                      className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                    >
                      <ArrowLeft className="size-3.5" />
                      Volver
                    </button>
                    <button
                      onClick={() => { setCode(''); setError(''); handleRequestCode(); }}
                      disabled={isLoading}
                      className="text-sm text-primary hover:text-primary/80 transition-colors"
                    >
                      Reenviar código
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
                className="flex flex-col items-center gap-4 py-4"
              >
                <motion.div
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ type: 'spring', stiffness: 200, damping: 15 }}
                >
                  <CheckCircle2 className="size-16 text-emerald-500" />
                </motion.div>
                <div className="text-center">
                  <h2 className="text-lg font-semibold">¡Bienvenido{username ? `, ${username}` : ''}!</h2>
                  <p className="text-sm text-muted-foreground mt-1">
                    Sesión iniciada correctamente
                  </p>
                </div>
                <div className="win11-spinner" />
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Footer */}
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5 }}
          className="text-center text-xs text-muted-foreground/50 mt-6"
        >
          Gestión Integral de Palomares · v0.2.0
        </motion.p>
      </div>
    </motion.div>
  );
}
