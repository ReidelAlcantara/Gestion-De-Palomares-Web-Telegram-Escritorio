// ============================================
// TEST DE CONTRATO: TOUR DE BIENVENIDA ↔ NAVEGACIÓN (v4.26.0)
// ============================================
// Encargo del dueño: el tour de bienvenida lleva «breve descripción
// de TODOS los módulos». Este test ata el contrato con la fuente
// real de módulos (BottomNav: barra flotante + dock + hoja «Más»):
// si mañana se añade un módulo a la navegación sin su lámina en el
// tour, el CI rompe — el tutorial no puede volver a quedarse
// desactualizado en silencio (misma clase de contrato que
// CLIENT_SENT_HEADERS ↔ CORS o webhook ↔ allowed_updates).
//
// Cobertura adicional de contenido: láminas con título/descripción
// reales, sin duplicados y con estilos completos (lo que renderiza
// el wizard se valida aquí en CI, no a mano).
// ============================================
import { describe, it, expect } from 'vitest';
import { TOUR_SLIDES, TOUR_MODULE_IDS } from '../tour-content';
import { NAV_MODULE_IDS } from '@/components/layout/BottomNav';

describe('Tour de bienvenida — contrato con la navegación', () => {
  it('cada módulo navegable tiene lámina (o cobertura explícita) en el tour', () => {
    // NAV_MODULE_IDS viene de BottomNav (fuente única de la
    // navegación); licencia/dashboard se cubren sin lámina propia
    // (dashboard es el DESTINO final del tour y licencia va dentro
    // de la lámina de Configuración) — por eso TOUR_MODULE_IDS es un
    // superconjunto: módulo nuevo en la barra sin cobertura = rojo.
    const sinLamina = NAV_MODULE_IDS.filter((id) => !TOUR_MODULE_IDS.includes(id));
    expect(
      sinLamina,
      `Módulos navegables sin lámina en el tour: ${sinLamina.join(', ')}`
    ).toEqual([]);
  });

  it('no hay láminas duplicadas ni módulos repetidos en la cobertura', () => {
    const ids = TOUR_SLIDES.map((s) => s.moduleId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(TOUR_MODULE_IDS).size).toBe(TOUR_MODULE_IDS.length);
  });

  it('cada lámina tiene título, descripción e icono reales (no placeholder)', () => {
    expect(TOUR_SLIDES.length).toBeGreaterThanOrEqual(8);
    for (const slide of TOUR_SLIDES) {
      expect(slide.title, `título vacío en ${slide.moduleId}`).toMatch(/\S/);
      // Descripción explicativa de verdad: una línea completa, no
      // una palabra suelta ni un «TODO»
      expect(
        slide.description.length,
        `descripción corta en ${slide.moduleId}`
      ).toBeGreaterThanOrEqual(40);
      // Placeholder de desarrollo (TODO/FIXME/XXX en MAYÚSCULAS,
      // sin flag i: la palabra española «todo» es legítima aquí)
      expect(slide.description).not.toMatch(/TODO\b|FIXME\b|XXX\b|undefined/);
      expect(slide.icon, `icono faltante en ${slide.moduleId}`).toBeDefined();
      expect(slide.color).toMatch(/text-/);
      expect(slide.bg).toMatch(/bg-/);
    }
  });

  it('los módulos pedidos por el dueño están presentes en el tour', () => {
    // Encargo literal: «cómo se registra una paloma, funcionamiento
    // de reproducción, tratamientos médicos, capturas y
    // competiciones, en fin, breve descripción de todos los módulos»
    const ids = TOUR_SLIDES.map((s) => s.moduleId);
    for (const requerido of [
      'mi-palomar',
      'reproduccion',
      'tratamientos',
      'capturas',
      'competiciones',
    ]) {
      expect(ids, `falta la lámina de ${requerido} (encargo del dueño)`).toContain(requerido);
    }
  });
});
