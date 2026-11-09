// ============================================
// QVAPAY LOGIN CARD - PalomaGest (F3, plan §7-F3)
// ============================================
// Tarjeta de login de la mini-app: UN solo botón "Continuar con
// QvaPay" (directriz oficial: sin formularios ni contraseñas dentro
// del contenedor — docs /docs/miniapps/identity).
//
// Flujo:
//   1. Botón (gesto del usuario) → QvaPay.auth.requestLogin({scopes:
//      ['profile']}) → diálogo nativo → init_data firmado.
//   2. POST /api/auth/qvapay { initData }  (SONDEO)
//        · cuenta ya vinculada → sesión JWT 30 d → onboarding.
//        · status 'unlinked' → panel "cuenta nueva": la identidad es
//          válida pero no tiene cuenta. DOS caminos:
//            - "Crear mi cuenta" → POST con create:true → sesión.
//            - "Ya tengo cuenta" → explicación honesta: la vinculación
//              de una cuenta Google/Telegram NO se hace por semejanza
//              de nombre (riesgo de secuestro); se hace desde la web
//              con la sesión habitual (F5: código de vinculación) o
//              por soporte. Así nadie pierde sus palomas ni duplica.
//   3. Errores del puente mapeados por código (qvapayLoginErrorMessage);
//      USER_CANCELLED es silencio (cerrar el diálogo no es un error).
//
// Se usa en AccountScreen (registro) y WebLoginScreen (login) — en
// plataforma qvapay AMBAS pantallas ofrecen exactamente esto y nada
// más (ningún otro método de login dentro de la mini-app).
// ============================================
'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Loader2, LogIn, UserPlus, Wallet, ArrowLeft, Info } from 'lucide-react';
import { toast } from 'sonner';
import { useAppStore } from '@/store/app-store';
import { useAuth, type AuthUser } from '@/components/providers/AuthProvider';
import { apiFetch } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { postAuthScreen } from '@/lib/flow';
import { qvapayLoginErrorMessage, type QvaPayBridge } from '@/lib/qvapay-client';

type CardStep = 'idle' | 'requesting' | 'unlinked' | 'creating';

interface QvaPaySessionResponse {
  success: boolean;
  status?: 'unlinked';
  qvaPayUsername?: string | null;
  token?: string;
  user?: AuthUser & { qvaPayUsername?: string | null };
  isNewAccount?: boolean;
  error?: string;
}

export function QvaPayLoginCard() {
  const [step, setStep] = useState<CardStep>('idle');
  const [error, setError] = useState<string | null>(null);
  const [qpHandle, setQpHandle] = useState<string | null>(null);
  const [pendingInitData, setPendingInitData] = useState<string | null>(null);

  const { login } = useAuth();
  const navigate = useAppStore((s) => s.navigate);
  const setRegistered = useAppStore((s) => s.setRegistered);
  const setTipsCompleted = useAppStore((s) => s.setTipsCompleted);
  const setUserData = useAppStore((s) => s.setUserData);

  const busy = step === 'requesting' || step === 'creating';

  /** Aplica la sesión (JWT + usuario) y salta al onboarding/dashboard. */
  const applySession = (token: string, user: AuthUser, isNewAccount: boolean) => {
    login(token, user);
    setRegistered(true);
    setTipsCompleted(Boolean(user.tipsCompleted));
    setUserData({
      username: user.username ?? '',
      loftName: user.loftName ?? null,
      loftPhoto: user.loftPhoto ?? null,
      location: user.location ?? null,
    });
    haptic.success();
    if (isNewAccount) {
      toast('¡Cuenta creada! Bienvenido a PalomaGest', { duration: 4000 });
    }
    navigate(postAuthScreen(user));
  };

  /** Llama a la ruta con el init_data ya obtenido (sondeo o creación). */
  const postAuth = (initData: string, create: boolean): Promise<QvaPaySessionResponse> =>
    apiFetch('/api/auth/qvapay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(create ? { initData, create: true } : { initData }),
    })
      .then(async (res) => ((await res.json()) as QvaPaySessionResponse))
      .catch(() => ({ success: false, error: 'Error de conexión. Revisa tu internet.' }));

  /** Paso 1: pedir el init_data al puente nativo (gesto del usuario). */
  const startLogin = async () => {
    const Q = (typeof window !== 'undefined' ? window.QvaPay : undefined) as
      | QvaPayBridge
      | undefined;
    if (!Q?.auth) {
      setError('El puente de QvaPay no está disponible. Abre PalomaGest desde la app de QvaPay.');
      return;
    }

    setError(null);
    setStep('requesting');
    let initData: string;
    try {
      const result = await Q.auth.requestLogin({ scopes: ['profile'] });
      initData = result.init_data;
    } catch (err) {
      // USER_CANCELLED → silencio (volver al botón); resto → mensaje
      const message = qvapayLoginErrorMessage(err);
      if (message) setError(message);
      setStep('idle');
      return;
    }
    if (!initData) {
      setError('QvaPay no devolvió datos de identidad. Inténtalo de nuevo.');
      setStep('idle');
      return;
    }

    // Paso 2: sondeo — ¿esta identidad ya tiene cuenta?
    const probe = await postAuth(initData, false);
    if (probe.success && probe.token && probe.user) {
      applySession(probe.token, probe.user, Boolean(probe.isNewAccount));
      return;
    }
    if (probe.status === 'unlinked') {
      setQpHandle(probe.qvaPayUsername ?? null);
      setPendingInitData(initData);
      setStep('unlinked');
      haptic.tick();
      return;
    }
    setError(probe.error || 'No se pudo verificar tu identidad de QvaPay.');
    setStep('idle');
  };

  /** Paso 3 (unlinked): crear la cuenta con la identidad ya verificada. */
  const confirmCreate = async () => {
    if (!pendingInitData) {
      setStep('idle');
      return;
    }
    setError(null);
    setStep('creating');
    const res = await postAuth(pendingInitData, true);
    if (res.success && res.token && res.user) {
      applySession(res.token, res.user, Boolean(res.isNewAccount));
      return;
    }
    // 401 posible si el init_data caducó mientras el usuario leía el
    // panel (ventana de 24 h — improbable): volver a empezar.
    setError(res.error || 'No se pudo crear tu cuenta. Inténtalo de nuevo.');
    setPendingInitData(null);
    setStep('idle');
  };

  return (
    <div className="w-full glass-card p-8 rounded-[3rem] space-y-5 shadow-2xl border-white/10">
      <div className="text-center space-y-1">
        <div className="inline-flex items-center justify-center size-14 rounded-2xl bg-primary/10 text-primary mb-2">
          <Wallet className="size-6" />
        </div>
        <h2 className="text-lg font-black uppercase tracking-tight">
          {step === 'unlinked' ? 'Nueva en PalomaGest' : 'Con QvaPay'}
        </h2>
        <p className="text-[10px] font-bold text-muted-foreground leading-relaxed">
          {step === 'unlinked'
            ? `Tu identidad${qpHandle ? ` (@${qpHandle})` : ''} aún no tiene cuenta aquí. Elige cómo continuar.`
            : 'Un toque y tu identidad queda verificada. Sin formularios ni contraseñas.'}
        </p>
        {/* Directriz de calidad QvaPay (§4.6): pedir solo los datos
            necesarios y explicar para qué se usan. Scope profile =
            usuario, nombre y avatar de la cuenta QvaPay; nada más. */}
        <p className="text-[9px] font-bold text-muted-foreground/70 leading-relaxed">
          Solo usamos tu usuario y nombre de QvaPay para crear tu cuenta
          y firmarte la sesión. No pedimos saldo, pagos ni datos
          adicionales.
        </p>
      </div>

      {step === 'unlinked' || step === 'creating' ? (
        <>
          <button
            onClick={confirmCreate}
            disabled={busy}
            className="w-full h-14 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-[0.2em] shadow-xl disabled:opacity-50 flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
          >
            {step === 'creating' ? (
              <Loader2 className="size-5 animate-spin" />
            ) : (
              <UserPlus className="size-5" />
            )}
            {step === 'creating' ? 'Creando cuenta…' : 'Crear mi cuenta con QvaPay'}
          </button>

          {/* Ruta honesta para quien ya tiene cuenta Google/Telegram:
              sin merge por semejanza (riesgo de secuestro); la
              vinculación verificada llega en F5 desde la web/APK. */}
          <div className="flex items-start gap-3 p-3 rounded-2xl bg-primary/5 border border-primary/10">
            <Info className="size-4 text-primary shrink-0 mt-0.5" />
            <p className="text-[9px] font-bold text-muted-foreground leading-relaxed">
              ¿Ya tienes cuenta con Google o Telegram? No la vincules aquí: entra a
              gestiondepalomares.cu con tu cuenta habitual y vincula QvaPay desde
              Configuración (próximamente) — así conservas tus palomas, crías y
              estadísticas en una sola cuenta.
            </p>
          </div>

          <button
            onClick={() => { setStep('idle'); setPendingInitData(null); setError(null); }}
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground hover:text-primary transition-colors disabled:opacity-50"
          >
            <ArrowLeft className="size-3.5" />
            Volver
          </button>
        </>
      ) : (
        <button
          onClick={startLogin}
          disabled={busy}
          className="w-full h-14 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-[0.2em] shadow-xl disabled:opacity-50 flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
        >
          {step === 'requesting' ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <LogIn className="size-5" />
          )}
          {step === 'requesting' ? 'Verificando…' : 'Continuar con QvaPay'}
        </button>
      )}

      {error && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="p-3 rounded-xl bg-destructive/10 text-destructive text-[10px] font-bold text-center uppercase tracking-widest"
        >
          {error}
        </motion.div>
      )}

      <div className="flex items-center justify-center gap-2 pt-1 text-muted-foreground/40">
        <Wallet className="size-3" />
        <span className="text-[9px] font-black uppercase tracking-[0.3em]">30 días de prueba gratis</span>
      </div>
    </div>
  );
}
