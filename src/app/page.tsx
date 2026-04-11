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

export default function Home() {
  return (
    // ThemeProvider: gestiona el modo claro/oscuro con la clase CSS
    // - attribute="class": aplica la clase "dark" al <html>
    // - defaultTheme="system": detecta la preferencia del sistema operativo
    // - enableSystem: permite seguir la preferencia del sistema
    // - disableTransitionOnChange: evita flash al cambiar tema
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange={false}
    >
      <AppShell />
    </ThemeProvider>
  );
}
