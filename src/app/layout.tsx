// ============================================
// LAYOUT RAÍZ - PalomaGest (Multiplataforma)
// Configuración principal de la aplicación:
// - idioma español (lang="es")
// - metadatos de la app
// - fuentes Geist (sans y mono)
// - Toaster para notificaciones
// - TelegramProvider: contexto de Telegram (en todos los entornos)
// - AuthProvider: autenticación unificada multiplataforma
//
// Nota: El script de Telegram se carga siempre. En entornos
// no-Telegram (Desktop/Browser), simplemente no encontrará
// initData y TelegramProvider marcará platform='browser'.
// Esto es seguro y no genera errores.
// ============================================
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { TelegramProvider } from "@/components/providers/TelegramProvider";
import { AuthProvider } from "@/components/providers/AuthProvider";
import { StatsigProviderWrapper } from "@/components/providers/StatsigProviderWrapper";
import { Analytics } from "@vercel/analytics/next";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Metadatos de la aplicación PalomaGest
export const metadata: Metadata = {
  title: "PalomaGest",
  description: "Gestión Integral de Palomares - Tu asistente completo para gestionar tu palomar desde Telegram y escritorio.",
  keywords: ["PalomaGest", "palomar", "palomas", "gestión", "Telegram MiniApp", "crianza", "reproducción", "escritorio", "desktop"],
  authors: [{ name: "Reidell Alcantara Castellanos" }],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <Script
          src="https://telegram.org/js/telegram-web-app.js"
          strategy="beforeInteractive"
        />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <TelegramProvider>
          <AuthProvider>
            <StatsigProviderWrapper>
              {children}
            </StatsigProviderWrapper>
          </AuthProvider>
        </TelegramProvider>
        <Toaster />
        <Analytics />
      </body>
    </html>
  );
}
