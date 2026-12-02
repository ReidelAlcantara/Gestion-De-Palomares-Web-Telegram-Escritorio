// ============================================
// COMPUERTA: NINGÚN dangerouslySetInnerHTML en src/
// ============================================
// v4.21.1 (ítem 3 del informe §7, plan fase 4 B1): la auditoría pedía
// revisar el dangerouslySetInnerHTML de los gráficos. La revisión real
// encontró que el único uso era `ui/chart.tsx` (wrapper shadcn/recharts
// con CERO referencias en la app — las pantallas importan Recharts
// directamente): código muerto cargando el único punto de inyección de
// HTML crudo del código. Se eliminó de raíz (más seguro que sanear).
//
// Esta compuerta (mismo patrón que verify-sw.mjs, pero dentro de la
// suite para que corra en cada PR) impide que el mecanismo vuelva a
// entrar desapercibido: si un componente necesita inyectar HTML crudo,
// hay que añadirlo EXPLÍCITAMENTE al allowlist de abajo, justificarlo
// en este comentario y sanear su entrada (ver PG-13 en el historial
// para el patrón de saneo de claves/valores).
// ============================================
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Raíz del código fuente (src/): este archivo vive en src/lib/__tests__. */
const SRC_ROOT = join(import.meta.dirname, '..', '..');

/** Allowlist deliberadamente VACÍA: hoy ningún archivo puede inyectar HTML crudo. */
const ALLOWED: string[] = [];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

describe('Compuerta v4.21.1 (ítem 3, plan fase 4): sin HTML crudo en src/', () => {
  it('ningún archivo de código usa dangerouslySetInnerHTML', () => {
    const offenders = walk(SRC_ROOT).filter((file) => {
      // Los tests y este propio archivo quedan fuera: el patrón buscado
      // aparece en el propio código de la compuerta.
      if (file.includes('__tests__') || file.endsWith('.test.ts') || file.endsWith('.test.tsx')) {
        return false;
      }
      const rel = file.slice(SRC_ROOT.length + 1);
      if (ALLOWED.includes(rel)) return false;
      if (!file.endsWith('.ts') && !file.endsWith('.tsx')) return false;
      return readFileSync(file, 'utf8').includes('dangerouslySetInnerHTML');
    });

    // Mensaje accionable: qué archivo y cómo salir del allowlist.
    expect(
      offenders.map((f) => f.slice(SRC_ROOT.length + 1)),
      'dangerouslySetInnerHTML solo puede volver con una entrada explícita en el allowlist de esta compuerta (con justificación y saneo de la entrada). Archivos ofensores:'
    ).toEqual([]);
  });
});
