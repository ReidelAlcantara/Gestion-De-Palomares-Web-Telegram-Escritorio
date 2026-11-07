// ============================================
// PÁGINA PRINCIPAL - PalomaGest
// Única ruta visible (/) que renderiza el AppShell.
// Actúa como punto de entrada del SPA (Single Page Application)
// con ThemeProvider de next-themes para soporte de modo claro/oscuro.
//
// La navegación entre pantallas se maneja completamente
// en el cliente usando Zustand (no hay rutas de Next.js adicionales).
// ============================================
'use client';

import { AppShell } from '@/components/layout/AppShell';
import { ThemeProvider } from 'next-themes';
import { QvaPayProvider } from '@/components/providers/QvaPayProvider';

export default function Home() {
  return (
    // ThemeProvider: gestiona el modo claro/oscuro con la clase CSS
    // - attribute="class": aplica la clase "dark" al <html>
    // - defaultTheme="dark": el aurora synthwave está diseñado para modo oscuro
    // - enableSystem: permite al usuario cambiar a claro desde Configuración
    // - disableTransitionOnChange: evita flash al cambiar tema
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem
      disableTransitionOnChange={false}
    >
      {/* F2: contorno de la mini-app de QvaPay (tema nativo, header,
          botón atrás, close al logout). Dentro del ThemeProvider porque
          sincroniza el tema de QvaPay con next-themes; fuera de la
          mini-app es un no-op total. */}
      <QvaPayProvider>
        <AppShell />
      </QvaPayProvider>
    </ThemeProvider>
  );
}
