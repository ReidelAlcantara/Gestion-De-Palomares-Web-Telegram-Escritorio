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
    SplashScreen: {
      launchShowDuration: 3000,
      launchAutoHide: true,
      backgroundColor: '#0F172A',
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
