// ============================================
// QVAPAY WEB LINK CARD - Vinculación de sesión (F5 + F6)
// ============================================
// Sección de Configuración visible SOLO dentro de la mini-app de
// QvaPay (plataforma 'qvapay'): el usuario introduce aquí el código
// de 6 caracteres que le muestra el navegador, la APK o la mini-app
// de Telegram (F6), y su sesión (identidad QvaPay ya verificada en
// F3) lo canjea de forma atómica.
// El otro extremo recibe en su polling un JWT de 30 días → sesión
// iniciada sin pedir credenciales QvaPay fuera del contenedor.
//
// Se monta al inicio del tab "Sistema" de ConfiguracionScreen.
// ============================================
'use client';

import { useState } from 'react';
import { Wallet, Link2, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { useQvaPay } from '@/components/providers/QvaPayProvider';
import { apiFetch } from '@/lib/api';
import { haptic } from '@/lib/haptics';

export function QvaPayWebLinkCard() {
  const { isQvaPay } = useQvaPay();
  const [code, setCode] = useState('');
  const [linking, setLinking] = useState(false);
  const [linked, setLinked] = useState(false);

  // Fuera de la mini-app no existe este flujo: la web, la APK y la
  // mini-app de Telegram son el OTRO extremo (muestran el código en
  // su pantalla de acceso).
  if (!isQvaPay) return null;

  const handleConfirm = async () => {
    const normalized = code.trim().toUpperCase().replace(/[\s-]/g, '');
    if (normalized.length !== 6) {
      toast.error('El código tiene 6 letras y números');
      return;
    }
    setLinking(true);
    try {
      const res = await apiFetch('/api/auth/qvapay-link/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: normalized }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setLinked(true);
        setCode('');
        haptic.success();
        toast.success('¡Listo! Vuelve a la otra pantalla: la sesión empezará sola.');
      } else {
        haptic.error();
        toast.error(data.error || 'No se pudo vincular el código');
      }
    } catch {
      toast.error('Error de conexión. Revisa tu internet.');
    } finally {
      setLinking(false);
    }
  };

  return (
    <div className="glass-card p-6 rounded-[2.5rem] space-y-4 border-primary/20">
      <div className="flex items-center gap-3">
        <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
          <Wallet className="size-5" />
        </div>
        <div className="flex-1">
          <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">Vincular Sesión</h3>
          <p className="text-[9px] font-bold text-muted-foreground opacity-70">
            Entra a PalomaGest también en tu PC, APK o Telegram
          </p>
        </div>
        {linked && (
          <div className="size-8 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
            <CheckCircle2 className="size-4" />
          </div>
        )}
      </div>

      <p className="text-[10px] font-bold text-muted-foreground/70 leading-relaxed">
        En la pantalla de acceso de <span className="text-foreground">gestiondepalomares.cu</span>, la
        APK o la mini-app de Telegram toca «Entrar con QvaPay»: aparecerá un código. Escríbelo aquí
        para abrir tu sesión en ese dispositivo. El código vive 10 minutos y solo sirve una vez.
      </p>

      <div className="flex gap-2">
        <input
          type="text"
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="one-time-code"
          placeholder="ABC123"
          maxLength={6}
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9\s-]/g, ''));
            setLinked(false);
          }}
          onKeyDown={(e) => e.key === 'Enter' && handleConfirm()}
          disabled={linking}
          className="flex-1 h-12 px-4 rounded-2xl bg-background/50 border-none shadow-sm text-center text-lg font-black tracking-[0.3em] text-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
        />
        <button
          onClick={handleConfirm}
          disabled={linking || code.trim().length !== 6}
          className="h-12 px-5 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-widest text-[9px] shadow-xl disabled:opacity-50 flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
        >
          {linking ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />}
          Vincular
        </button>
      </div>
    </div>
  );
}
