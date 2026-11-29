// ============================================
// PÁGINA /auth/complete — ATERRIZAJE DEL APP LINK DE RETORNO (B4)
// ============================================
// El webview de la APK, tras completar el login con Google en el
// origen público, pidió un link-code y navegó aquí:
//
//   https://gestiondepalomares.cu/auth/complete?code=…&nonce=…
//
// Android entrega esta URL a la APK verificada (assetlinks.json +
// autoVerify — MainActivity la recibe como appUrlOpen y el shell canjea
// code+nonce en /api/auth/exchange por una sesión NATIVA propia). Esta
// página es lo que ve el navegador/usuario si el App Link NO atiende
// (APK no instalada, verificación pendiente, WebView de terceros):
// información + salida limpia. Ni el JWT ni el token opaco viajan en
// la URL — viaja un código de un solo uso (60 s).
//
// Nota: el query (code/nonce) se limpia de la barra de inmediato por
// prudencia (el código puede quedar expuesto en la pantalla/historial
// si Android NO abre la app — ya quemado por el canje o caducado a los
// 60 s, pero no se deja reposar).
// ============================================
'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Smartphone, Loader2 } from 'lucide-react';

export default function AuthCompletePage() {
  const [phase, setPhase] = useState<'opened' | 'done'>('opened');

  useEffect(() => {
    // Limpiar el query de la barra/historial inmediatamente (el code
    // es de un solo uso, pero no se deja expuesto en la URL visible).
    try {
      window.history.replaceState(null, '', '/auth/complete');
    } catch {
      /* history bloqueado */
    }
    // Breve confirmación visual antes de cerrar (si la app atendió el
    // link, Android ya cambió a la APK y esto nunca se ve completo).
    const t = setTimeout(() => setPhase('done'), 1200);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="absolute inset-0 aurora-bg opacity-30 pointer-events-none" />
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card p-8 rounded-3xl max-w-sm w-full text-center space-y-4 relative z-10"
      >
        {phase === 'opened' ? (
          <>
            <Loader2 className="size-10 mx-auto animate-spin text-primary" />
            <h1 className="text-lg font-black uppercase tracking-tight">
              Abriendo PalomaGest
            </h1>
            <p className="text-xs font-bold text-muted-foreground leading-relaxed">
              Devolviendo la sesión a la app de Android… La app debe abrir
              sola con tu sesión iniciada.
            </p>
          </>
        ) : (
          <>
            <CheckCircle2 className="size-10 mx-auto text-primary" />
            <h1 className="text-lg font-black uppercase tracking-tight">
              Sesión devuelta
            </h1>
            <p className="text-xs font-bold text-muted-foreground leading-relaxed">
              Si la app no se abrió, ábrela desde el icono: tu sesión ya
              quedó entregada de forma segura.
            </p>
          </>
        )}
        <a
          href="/"
          className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-muted-foreground hover:text-foreground pt-2"
        >
          <Smartphone className="size-3" /> Ir a la versión web
        </a>
      </motion.div>
    </div>
  );
}
