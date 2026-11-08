// ============================================
// TELEGRAM IDENTITY CHOICE - Elección de identidad (F6, plan v1.1)
// ============================================
// Botones de elección de identidad para la mini-app de Telegram:
// «Continuar con Telegram» (initData — el auto-login pasa a requerir
// este tap explícito) y «Entrar con QvaPay» (flujo de código de F5
// canjeado desde la mini-app de QvaPay; patrón WhatsApp Web).
//
// Lo comparten:
// - AccountScreen ('register'): paso 1 del onboarding en el canal
// - WebLoginScreen ('desktop-login'): pantalla de acceso del canal
//
// El canal se MANTIENE (decisión del orquestador 2026-11-09): QvaPay
// entra como segunda identidad disponible, no como reemplazo.
// ============================================
'use client';

import { motion } from 'framer-motion';
import { Send, Wallet } from 'lucide-react';
import { haptic } from '@/lib/haptics';

interface TelegramIdentityChoiceProps {
  /** Al tocar «Continuar con Telegram» (guarda la elección el caller). */
  onTelegram: () => void;
  /** Al tocar «Entrar con QvaPay» (guarda la elección el caller). */
  onQvaPay: () => void;
  disabled?: boolean;
}

export function TelegramIdentityChoice({
  onTelegram,
  onQvaPay,
  disabled = false,
}: TelegramIdentityChoiceProps) {
  return (
    <div className="space-y-4">
      <div className="text-center space-y-2 mb-2">
        <h2 className="text-xl font-black uppercase tracking-tight">Tu Identidad</h2>
        <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest opacity-40 leading-relaxed">
          Elige cómo quieres entrar a PalomaGest
        </p>
      </div>

      {/* Continuar con Telegram: initData (ahora con tap explícito) */}
      <motion.button
        whileTap={{ scale: 0.98 }}
        onClick={() => { haptic.tick(); onTelegram(); }}
        disabled={disabled}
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

      {/* Entrar con QvaPay: código canjeado desde la mini-app de QvaPay */}
      <motion.button
        whileTap={{ scale: 0.98 }}
        onClick={() => { haptic.tick(); onQvaPay(); }}
        disabled={disabled}
        className="w-full p-4 rounded-2xl glass-card border-2 border-transparent hover:border-primary/30 transition-all flex items-center gap-3 group disabled:opacity-50"
      >
        <div className="size-10 rounded-xl bg-[#5547d8]/10 flex items-center justify-center group-hover:scale-110 transition-transform">
          <Wallet className="size-5 text-[#5547d8]" />
        </div>
        <div className="text-left flex-1">
          <p className="text-sm font-black uppercase tracking-tight">Entrar con QvaPay</p>
          <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-50">
            Código que canjeas en la app QvaPay
          </p>
        </div>
      </motion.button>

      <p className="text-[9px] font-bold text-muted-foreground/60 text-center leading-relaxed px-2">
        Puedes cambiar de método cuando quieras cerrando sesión.
      </p>
    </div>
  );
}
