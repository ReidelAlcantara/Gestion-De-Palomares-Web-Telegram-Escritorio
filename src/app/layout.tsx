// ============================================
// LAYOUT RAÍZ - PalomaGest (Web App + PWA)
// - idioma español (lang="es")
// - metadatos de la app + PWA (manifest, theme-color, icons)
// - viewport optimizado para móvil y PWA instalable
// - fuentes Geist (sans y mono)
// - Toaster para notificaciones
// - TelegramProvider: contexto de Telegram (en todos los entornos)
// - AuthProvider: autenticación unificada (Telegram + Web JWT)
// ============================================
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import { TelegramProvider } from "@/components/providers/TelegramProvider";
import { AuthProvider } from "@/components/providers/AuthProvider";
import { SyncProvider } from "@/lib/sync/provider";
import { Analytics } from "@vercel/analytics/next";

// v4.16.0 (PG-12, plan fase 2 §3.1): render POR REQUEST. La CSP con nonce
// exige que el HTML se genere con el nonce del request (Next solo estampa
// el nonce en sus scripts cuando el render VE los headers del request —
// un HTML prerenderizado al build queda sin nonce y la política estricta
// lo bloquearía entero; hallazgo de la fase report-only contra producción).
// El SW de la PWA ya carga el documento con NetworkFirst + caché runtime
// ("start-url"): la app offline NO depende del prerender — no hay pérdida.
// scripts/build-mobile.mjs retira esta línea para el export estático de la
// APK (un export estático no puede renderizar por request; la APK no usa
// CSP de headers: su bundle se sirve localmente desde el WebView).
export const dynamic = "force-dynamic";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#FFFFFF' },
    { media: '(prefers-color-scheme: dark)', color: '#01084E' },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
  ),
  title: {
    default: "PalomaGest",
    template: "%s · PalomaGest",
  },
  description: "Gestión Integral de Palomares - Tu asistente completo para gestionar tu palomar: palomas, reproducción, tratamientos médicos, capturas, estadísticas y más.",
  applicationName: "PalomaGest",
  keywords: ["PalomaGest", "palomar", "palomas", "gestión", "Telegram MiniApp", "PWA", "crianza", "reproducción", "palomas mensajeras"],
  authors: [{ name: "Reidell Alcantara Castellanos" }],
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'PalomaGest',
  },
  formatDetection: {
    telephone: false,
    email: false,
    address: false,
  },
  icons: {
    icon: [
      { url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/favicon-16.png', sizes: '16x16', type: 'image/png' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
    shortcut: ['/favicon.ico'],
  },
  other: {
    'mobile-web-app-capable': 'yes',
    'apple-mobile-web-app-capable': 'yes',
    'apple-mobile-web-app-status-bar-style': 'black-translucent',
    'apple-mobile-web-app-title': 'PalomaGest',
    'application-name': 'PalomaGest',
    'msapplication-TileColor': '#01084E',
    'msapplication-tap-highlight': 'no',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <TelegramProvider>
          <AuthProvider>
            <SyncProvider>{children}</SyncProvider>
          </AuthProvider>
        </TelegramProvider>
        <Toaster />
        <SonnerToaster />
        <Analytics />
        {/* v4.2.0 (auditoría A1): beforeInteractive — el script oficial de
            Telegram debe existir ANTES de hidratar para que
            TelegramProvider/detectPlatform vean window.Telegram en la
            carga fría de la MiniApp (antes: afterInteractive → snapshot
            cacheado con platform 'browser', ready()/expand() nunca
            ejecutados y drawer desactivado). Next lo inyecta en <head>.
            v4.16.0 (PG-12): los scripts que Next inyecta aquí reciben el
            NONCE del middleware (CSP del request) — listados en script-src
            por nonce, no por origen con unsafe-inline. */}
        <Script
          src="https://telegram.org/js/telegram-web-app.js"
          strategy="beforeInteractive"
        />
        {/* F2 (mini-app QvaPay): puente del SIMULADOR de QvaPay — SOLO
            EN DESARROLLO (PG-11, auditoría 2026-11-28).

            ANTES se cargaba globalmente en producción con
            beforeInteractive: un script de terceros ejecutándose en el
            origen de TODAS las páginas (web/PWA/Telegram incluidas) —
            superficie de cadena de suministro y trabajo innecesario
            antes de hidratar.

            En PRODUCCIÓN no hace falta: la mini-app REAL de QvaPay
            inyecta window.QvaPay por sí misma ANTES de cargar la página
            (docs oficiales del SDK) — detectPlatform()/AuthProvider ven
            el puente sin ningún script nuestro. El simulador solo se usa
            para iterar el contorno qvapay contra el dev server local. */}
        {process.env.NODE_ENV === 'development' && (
          <Script
            src="https://www.qvapay.com/miniapps/sdk-sim.js"
            strategy="beforeInteractive"
          />
        )}
        {/* v4.16.0 (PG-12, plan fase 2 §3.2): anti-flash — los DOS scripts
            inline (qvapay-noflash + platform-web-noflash) migraron a
            /anti-flash.js (archivo externo bloqueante, diminuto). Eran la
            causa de que script-src mantuviera 'unsafe-inline' desde la
            Fase 1; como archivo externo el nonce del middleware los cubre
            y sobreviven a cualquier cambio del mecanismo de nonce
            (opción preferida del plan §3.2.2). */}
        <Script src="/anti-flash.js" strategy="beforeInteractive" />
      </body>
    </html>
  );
}
