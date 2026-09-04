'use client';

// ============================================
// GLOBAL ERROR BOUNDARY - App Router (Fase 2)
// ============================================
// Última barrera de React: errores de render que rompen el
// árbol completo. Reporta a Sentry (solo si hay DSN, carga
// perezosa) y muestra un mensaje al usuario.
//
// NOTA: global-error sustituye el documento completo — debe
// renderizar <html> y <body> él mismo.
// ============================================
import { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Reportar solo si Sentry está configurado (carga perezosa:
    // sin DSN el bundle no incluye el SDK en esta página)
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
      void import('@sentry/nextjs').then((Sentry) => {
        Sentry.captureException(error);
      });
    } else {
      console.error('[GlobalError]', error);
    }
  }, [error]);

  return (
    <html lang="es">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '16px',
          fontFamily: 'system-ui, sans-serif',
          background: '#01084E',
          color: '#fff',
          padding: '24px',
          textAlign: 'center',
        }}
      >
        <h1 style={{ fontSize: '1.5rem', fontWeight: 800, margin: 0 }}>
          Algo salió mal
        </h1>
        <p style={{ opacity: 0.8, margin: 0, maxWidth: '420px' }}>
          Ocurrió un error inesperado en la aplicación. Puedes reintentar.
        </p>
        <button
          onClick={reset}
          style={{
            background: '#fff',
            color: '#01084E',
            border: 'none',
            borderRadius: '8px',
            padding: '10px 24px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Reintentar
        </button>
      </body>
    </html>
  );
}
