// ============================================
// GOOGLE SIGN-IN BUTTON - PalomaGest
// Botón "Continuar con Google" (Google Identity Services).
//
// - Se renderiza SOLO si NEXT_PUBLIC_GOOGLE_CLIENT_ID está presente
//   en build time (si no: null → la pantalla de login ni lo muestra,
//   el feature queda dormante hasta activar las credenciales).
// - Carga el script GSI (accounts.google.com/gsi/client) bajo demanda
//   con next/script (afterInteractive) y renderiza el botón oficial
//   en un contenedor propio (mismo tamaño/tema que el resto de botones).
// - El callback recibe el ID token (credential) y lo POSTea a
//   /api/auth/google, que verifica la firma server-side (tokeninfo)
//   y devuelve el MISMO JWT de sesión que email/telegram → login().
//
// Nota APK (Capacitor): el WebView sirve la app estática con origen
// https://localhost — para que Google acepte el botón dentro de la
// APK, "https://localhost" debe figurar como origen autorizado del
// OAuth Client (ver docs/google-auth-setup.md, paso APK).
// Nota Telegram MiniApp: esta pantalla no se muestra (login por
// initData automático), sin impacto.
// ============================================
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import { useAuth } from '@/components/providers/AuthProvider';
import { useAppStore } from '@/store/app-store';
import { apiFetch } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { postAuthScreen } from '@/lib/flow';
import { Loader2 } from 'lucide-react';

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

// Tipado mínimo del objeto global de Google Identity Services
interface GoogleCredentialResponse {
  credential?: string;
}
interface GoogleAccounts {
  accounts: {
    id: {
      initialize: (config: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
        auto_select?: boolean;
        cancel_on_tap_outside?: boolean;
      }) => void;
      renderButton: (
        parent: HTMLElement,
        options: Record<string, string | number>
      ) => void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleAccounts;
  }
}

export function GoogleSignInButton({ onError }: { onError?: (msg: string) => void }) {
  const { login } = useAuth();
  const navigate = useAppStore((s) => s.navigate);
  const setRegistered = useAppStore((s) => s.setRegistered);
  const setTipsCompleted = useAppStore((s) => s.setTipsCompleted);
  const setUserData = useAppStore((s) => s.setUserData);

  const containerRef = useRef<HTMLDivElement>(null);
  const [scriptReady, setScriptReady] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const renderedRef = useRef(false);

  // Callback de credential: intercambia el ID token por la sesión de la app
  const handleCredential = useCallback(
    async (response: GoogleCredentialResponse) => {
      if (!response.credential) {
        onError?.('No se recibió la credencial de Google');
        return;
      }
      setIsVerifying(true);
      haptic.tick();
      try {
        const res = await apiFetch('/api/auth/google', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credential: response.credential }),
        });
        const data = await res.json();

        if (res.ok && data.token && data.user) {
          login(data.token, data.user);
          setRegistered(true);
          setTipsCompleted(Boolean(data.user.tipsCompleted));
          setUserData(data.user);
          haptic.success();
          // v4.0.0: cuenta nueva (sin palomar) → configurar palomar;
          // cuenta existente → dashboard.
          navigate(postAuthScreen(data.user));
        } else {
          // 503 configured:false, 401 token inválido, 429 rate limit…
          onError?.(data.error || 'No se pudo iniciar sesión con Google');
          haptic.error();
        }
      } catch {
        onError?.('Error de conexión con el servidor');
        haptic.error();
      } finally {
        setIsVerifying(false);
      }
    },
    [login, navigate, onError, setRegistered, setTipsCompleted, setUserData]
  );

  // Inicializar GIS + renderizar el botón oficial cuando el script carga
  useEffect(() => {
    if (!scriptReady || !GOOGLE_CLIENT_ID || !containerRef.current) return;
    if (renderedRef.current) return;
    const gsi = window.google?.accounts?.id;
    if (!gsi) return;

    gsi.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: handleCredential,
      cancel_on_tap_outside: true,
    });
    // Botón oficial de Google, dimensionado como los botones del login
    // (tipo standard + tema filled_black para la estética oscura de la app)
    gsi.renderButton(containerRef.current, {
      type: 'standard',
      theme: 'filled_black',
      size: 'large',
      shape: 'pill',
      text: 'continue_with',
      logo_alignment: 'left',
      width: 320,
    });
    renderedRef.current = true;
  }, [scriptReady, handleCredential]);

  // Sin client ID la feature está desactivada: no renderizar nada
  if (!GOOGLE_CLIENT_ID) return null;

  return (
    <>
      <Script
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onLoad={() => setScriptReady(true)}
        onError={() => onError?.('No se pudo cargar el botón de Google')}
      />
      <div className="relative w-full flex justify-center">
        {/* Overlay de verificación mientras el servidor valida el token */}
        {isVerifying && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/80 backdrop-blur-sm rounded-2xl">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              <span className="text-[10px] font-black uppercase tracking-widest">Verificando…</span>
            </div>
          </div>
        )}
        <div ref={containerRef} className="[&>div]:flex [&>div]:justify-center min-h-11" />
      </div>
    </>
  );
}
