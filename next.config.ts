// ============================================
// NEXT.JS CONFIG - PalomaGest (Web App + PWA + APK)
// ============================================
// - PWA (Service Worker, manifest, cache offline)
// - Optimización de imágenes (Cloudinary + Vercel Blob)
// - Headers CORS para API routes + PWA manifest
// - Validación estricta de TypeScript en build
//
// MODO MÓVIL (APK con Capacitor):
// Cuando MOBILE_BUILD=1 se exporta la configuración móvil
// (output 'export', sin PWA ni API routes) en lugar de la
// web. Ver scripts/build-mobile.mjs.
// ============================================
import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

// ============================================
// Configuración para la APK (export estático):
// - output 'export' → genera /out con HTML/CSS/JS estático
// - Sin PWA (Capacitor maneja el ciclo de vida en APK)
// - Imágenes sin optimizar (las URLs ya apuntan a Cloudinary)
// - trailingSlash para rutas desde file:// en la APK
// ============================================
const mobileConfig: NextConfig = {
  output: 'export',
  images: {
    unoptimized: true,
  },
  trailingSlash: true,
  typescript: {
    ignoreBuildErrors: false,
  },
  reactStrictMode: false,
};

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.public.blob.vercel-storage.com',
      },
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
    ],
  },
  // Validación estricta de TypeScript durante build
  // (anteriormente estaba en true para evitar fallos en CI;
  //  ahora lo dejamos en false para detectar errores reales)
  typescript: {
    ignoreBuildErrors: false,
  },
  reactStrictMode: false,
  // Headers para CORS en API routes + PWA
  async headers() {
    return [
      {
        source: '/api/:path*',
        headers: [
          // NOTA: se eliminó 'Access-Control-Allow-Credentials' porque la
          // combinación credenciales + origen '*' es inválida según la spec
          // CORS. La autenticación viaja en headers (Authorization /
          // X-Telegram-Init-Data), que ya están permitidos abajo, y así el
          // APK de Capacitor y la web PWA pueden llamar a la API sin problema.
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Access-Control-Allow-Methods', value: 'GET,POST,PUT,DELETE,PATCH,OPTIONS' },
          { key: 'Access-Control-Allow-Headers', value: 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, X-Telegram-Init-Data' },
        ],
      },
      {
        // Manifest con MIME correcto (necesario para PWA installable)
        source: '/manifest.json',
        headers: [
          { key: 'Content-Type', value: 'application/manifest+json' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      {
        // Service Worker no debe cachearse agresivamente
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ];
  },
};

// ============================================
// Export: configuración móvil para APK si MOBILE_BUILD=1,
// configuración web (PWA) en caso contrario
// (única sentencia export para mantener el módulo estático)
// ============================================
const isMobileBuild = process.env.MOBILE_BUILD === '1';

const withPWA = withPWAInit({
  dest: "public",
  cacheOnFrontEndNav: true,
  aggressiveFrontEndNavCaching: true,
  reloadOnOnline: true,
  disable: process.env.NODE_ENV === "development",
  workboxOptions: {
    disableDevLogs: true,
  },
});

export default isMobileBuild
  ? mobileConfig // Export estático: sin servidor, sin SW, sin headers
  : withPWA(nextConfig);
