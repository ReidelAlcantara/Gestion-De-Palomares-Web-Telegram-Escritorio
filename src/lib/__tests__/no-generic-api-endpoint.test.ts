// ============================================
// COMPUERTA: SIN ENDPOINT GENÉRICO EN /api (ítem 5, plan fase 4 §B2)
// ============================================
// El informe §7 (ítem 5) pidió "eliminar el endpoint genérico /api o
// documentar el endpoint de salud". La verificación de entrada encontró
// que src/app/api/route.ts NO existe (la raíz de /api ya es 404) — la
// decisión correcta y explícita: la superficie operativa son los
// endpoints NOMBRADOS (ver docs/DEPLOY.md §endpoints-operativos). Esta
// compuerta impide que un handler raíz vuelva a crecer (traería un punto
// de catch-all donde colgar lógica sin contrato). La verificación
// DINÁMICA del 404 corre en el smoke diario de producción (smoke.spec.ts
// "GET /api raíz → 404").
// ============================================
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const API_ROOT = join(import.meta.dirname, '..', '..', 'app', 'api');

describe('Compuerta v4.22.0 (ítem 5, plan fase 4 §B2): sin endpoint genérico /api', () => {
  it('NO existe src/app/api/route.ts (la raíz de /api es 404 por diseño)', () => {
    expect(
      existsSync(join(API_ROOT, 'route.ts')),
      'src/app/api/route.ts existe — un handler raíz de /api convierte la raíz en endpoint genérico. ' +
        'Si hace falta superficie nueva: endpoint NOMBRADO (src/app/api/<nombre>/route.ts) con su contrato documentado en docs/DEPLOY.md.'
    ).toBe(false);
  });

  it('la superficie operativa documentada SÍ existe (health/version/release nombrados)', () => {
    // La compuerta no es "cero rutas": los tres endpoints públicos
    // documentados en docs/DEPLOY.md deben seguir existiendo (si uno
    // se moviera, la documentación y los consumidores quedan huérfanos).
    for (const named of ['health', 'version', 'release']) {
      expect(existsSync(join(API_ROOT, named, 'route.ts')), `src/app/api/${named}/route.ts no existe`).toBe(true);
    }
  });

  it('docs/DEPLOY.md documenta la tabla de endpoints operativos públicos (ítem 5)', () => {
    const deployMd = readFileSync(join(API_ROOT, '..', '..', '..', 'docs', 'DEPLOY.md'), 'utf8');
    // El rol de /api/health (endpoint de salud, público a propósito) debe
    // vivir en la documentación, no solo en el comentario del código.
    expect(deployMd).toContain('/api/health');
    expect(deployMd).toContain('/api/version');
    expect(deployMd).toContain('/api/release');
    expect(deployMd.toLowerCase()).toContain('salud');
  });
});
