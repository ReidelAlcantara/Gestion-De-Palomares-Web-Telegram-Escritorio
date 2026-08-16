// ============================================
// NEXT.JS CONFIG MOBILE - PalomaGest (Build estático para APK)
// ============================================
// Esta configuración se usa SOLO para generar el build estático
// que se empaqueta en la APK de Android con Capacitor.
//
// Diferencias con next.config.ts (web):
// - output: 'export' → genera HTML/CSS/JS estático en /out
// - Sin PWA (no hay Service Worker en APK, Capacitor maneja el cache)
// - Sin API routes (las APIs viven en Vercel, la APK las llama remotamente)
// - Sin headers() (no hay servidor, es estático)
// - Sin images.remotePatterns (las imágenes se optimizan en Cloudinary)
//
// Uso:
//   npm run build:mobile
//   npx cap sync android
//   npx cap open android  (abre Android Studio)
// ============================================
import type { NextConfig } from "next";

const mobileConfig: NextConfig = {
  // Export estático: genera /out con assets listos para Capacitor
  output: 'export',

  // No optimizar imágenes en build (las URLs ya apuntan a Cloudinary)
  images: {
    unoptimized: true,
  },

  // Para export estático, trailingSlash sirve para que las rutas
  // dinámicas funcionen al abrirse desde file:// en la APK
  trailingSlash: true,

  // Validación estricta de TypeScript
  typescript: {
    ignoreBuildErrors: false,
  },

  reactStrictMode: false,

  // Sin headers() — es estático, no hay servidor
  // Sin rewrites() — las API calls van directas a Vercel vía apiFetch
};

export default mobileConfig;
