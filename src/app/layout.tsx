// ============================================
// LAYOUT RAÍZ - PalomaGest
// Configuración principal de la aplicación:
// - idioma español (lang="es")
// - metadatos de la app
// - fuentes Geist (sans y mono)
// - Toaster para notificaciones
// Nota: ThemeProvider se maneja en page.tsx para
// evitar problemas de hidratación con next-themes
// ============================================
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { TelegramProvider } from "@/components/providers/TelegramProvider";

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
  description: "Gestión Integral de Palomares - Tu asistente completo para gestionar tu palomar desde Telegram.",
  keywords: ["PalomaGest", "palomar", "palomas", "gestión", "Telegram MiniApp", "crianza", "reproducción"],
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
          {children}
        </TelegramProvider>
        <Toaster />
      </body>
    </html>
  );
}
