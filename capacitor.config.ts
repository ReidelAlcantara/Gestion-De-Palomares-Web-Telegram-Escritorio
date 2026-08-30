// ============================================
// CAPACITOR CONFIG - PalomaGest Android
// ============================================
// Configuración para generar APK Android que envuelve la web app
// con build estático (Opción B) y llama a las APIs en Vercel.
//
// Package ID: com.ada.palomagest.com
// Distribución: APK directo descargable (no Play Store)
// ============================================
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ada.palomagest.com',
  appName: 'PalomaGest',
  webDir: 'out',
  // URL del backend en Vercel — las API calls desde la APK van aquí
  server: {
    // No usar url de backend para el WebView (cargamos assets locales)
    // pero el cliente JS usa esta URL para fetch a /api/*
    androidScheme: 'https',
  },
  android: {
    // Permitir HTTP si fuera necesario (por defecto solo HTTPS)
    allowMixedContent: false,
    // Capturar links externos en el navegador del sistema
    captureInput: true,
  },
  plugins: {
    // Iconos claros (tema oscuro de la app) en barra de estado y barra de gestos.
    // Capacitor 8 es edge-to-edge por defecto (targetSdk 36): el WebView se
    // extiende bajo las barras del sistema y la app gestiona los insets vía
    // CSS (`--safe-area-inset-*` inyectadas por Capacitor, ver globals.css).
    SystemBars: {
      style: 'DARK',
    },
    SplashScreen: {
      launchShowDuration: 3000,
      launchAutoHide: true,
      backgroundColor: '#01084E',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      androidSpinnerStyle: 'large',
      spinnerColor: '#3B82F6',
      splashFullScreen: true,
      splashImmersive: true,
    },
    // Configuración de notificaciones push (futuro)
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
