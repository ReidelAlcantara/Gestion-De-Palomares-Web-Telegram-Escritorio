// ============================================
// TEST DE CONTRATO: WEBHOOK ↔ BOTONES DEL BOT (v4.25.2)
// ============================================
// Encadena TRES fuentes que deben estar siempre sincronizadas:
//
//   1. src/lib/telegram-webhook-config.ts — tipos de update declarados
//      (fuente única, la lee el script de registro).
//   2. scripts/set-telegram-webhook.mjs — la lista que REALLY se envía
//      a setWebhook (copia ejecutable para Node puro).
//   3. src/app/api/webhooks/telegram/route.ts — el handler.
//   4. Los callback_data EMITIDOS por la app (cualquier botón inline
//      nuevo en src/ debe tener rama de manejo en el handler).
//
// HISTORIA: el 2026-11-14 el webhook quedó registrado con
// allowed_updates=[message, pre_checkout_query]; los botones inline
// (lic:/weblogin:) llegaron después y Telegram los FILTRABA en origen
// — el «✅ Conceder acceso» pulsaba en el vacío. Este test falla si:
//   - se emite un callback_data sin familia manejada en la ruta;
//   - el handler despacha un tipo de update que no está registrado;
//   - se registra un tipo que la ruta no despacha;
//   - script y config TS divergen.
// ============================================
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  WEBHOOK_ALLOWED_UPDATES,
} from '../telegram-webhook-config';
import { WEBLOGIN_CALLBACK_PREFIX } from '../telegram-link-server';

// Raíz del repo. jsdom reescribe import.meta.url a http://localhost
// (fileURLToPath explota), así que se usa process.cwd(): vitest corre
// SIEMPRE desde la raíz del repo (npm test → vitest run, en local y
// en CI por igual).
const REPO_ROOT = process.cwd();
const ROUTE_SRC = readFileSync(
  join(REPO_ROOT, 'src/app/api/webhooks/telegram/route.ts'),
  'utf8'
);
const SCRIPT_SRC = readFileSync(
  join(REPO_ROOT, 'scripts/set-telegram-webhook.mjs'),
  'utf8'
);

/** Extrae los strings de un array literal `export const X = ['a','b']`. */
function extractArrayStrings(source: string, constName: string): string[] {
  const match = source.match(
    new RegExp(`export const ${constName}\\s*=\\s*\\[([^\\]]*)\\]`)
  );
  if (!match) throw new Error(`No se encontró ${constName} en el fuente`);
  return [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
}

/** Recorre src/ (sin tests) devolviendo el contenido de cada .ts/.tsx. */
function scanSrcFiles(): { path: string; source: string }[] {
  const results: { path: string; source: string }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, name.name);
      if (name.isDirectory()) {
        if (name.name === '__tests__') continue;
        walk(full);
      } else if (/\.(ts|tsx)$/.test(name.name) && !/\.test\./.test(name.name)) {
        results.push({ path: full, source: readFileSync(full, 'utf8') });
      }
    }
  };
  walk(join(REPO_ROOT, 'src'));
  return results;
}

// Familias de callback_data que el handler de la ruta sabe despachar.
// Cada familia exige un ANCLA textual en el fuente de la ruta: si el
// ancla desaparece (refactor que rompa el manejo), el test falla.
const HANDLED_CALLBACK_FAMILIES: Array<{
  family: string;
  routeAnchor: RegExp;
}> = [
  {
    // «✅ Conceder acceso» / «Cancelar» (login web/APK por código)
    family: WEBLOGIN_CALLBACK_PREFIX,
    routeAnchor: /startsWith\(WEBLOGIN_CALLBACK_PREFIX\)/,
  },
  {
    // «✅ Aprobar» (licencias — notificación y comprobante al admin)
    family: 'lic:approve:',
    routeAnchor: /lic:\(approve\|reject\)/,
  },
  {
    // «❌ Rechazar» (ídem)
    family: 'lic:reject:',
    routeAnchor: /lic:\(approve\|reject\)/,
  },
];

describe('Contrato del webhook del bot (allowed_updates ↔ handler ↔ botones)', () => {
  it('la config declara exactamente los tipos que el bot necesita', () => {
    // El set EXACTO (ni más ni menos): cada uno tiene rama en la ruta.
    expect([...WEBHOOK_ALLOWED_UPDATES].sort()).toEqual([
      'callback_query',
      'message',
      'pre_checkout_query',
    ]);
    // La lección del incidente: sin callback_query NINGÚN botón
    // inline del bot responde (Telegram filtra en origen).
    expect(WEBHOOK_ALLOWED_UPDATES).toContain('callback_query');
  });

  it('el script de registro envía la MISMA lista que la config TS', () => {
    const scriptList = extractArrayStrings(SCRIPT_SRC, 'ALLOWED_UPDATES');
    expect(scriptList.sort()).toEqual([...WEBHOOK_ALLOWED_UPDATES].sort());
  });

  it('la ruta maneja cada tipo registrado — y registra cada tipo que maneja', () => {
    // Tipos que la ruta referencia (update.<tipo>)
    const referenced = new Set(
      [...ROUTE_SRC.matchAll(/update\.([a-zA-Z_]+)/g)].map((m) => m[1])
    );
    const registered = new Set<string>(WEBHOOK_ALLOWED_UPDATES);

    // Handler sin registro: el update NUNCA llegaría (bug del
    // «Conceder acceso»: rama perfecta que Telegram no entregaba).
    const handledButNotRegistered = [...referenced].filter(
      (t) => !registered.has(t)
    );
    expect(handledButNotRegistered).toEqual([]);

    // Registro sin handler: Telegram entrega updates que caen al
    // return por defecto — ruido y falsa cobertura.
    const registeredButNotHandled = [...registered].filter(
      (t) => !referenced.has(t)
    );
    expect(registeredButNotHandled).toEqual([]);
  });

  it('todo callback_data emitido en src/ tiene familia manejada y ancla viva en la ruta', () => {
    const emitted: string[] = [];
    for (const file of scanSrcFiles()) {
      for (const m of file.source.matchAll(
        /callback_data:\s*([`'"])([^`'"]+)\1/g
      )) {
        emitted.push(m[2]);
      }
    }

    // Sanidad: el bot SÍ emite botones (si esto vacía, alguien rompió
    // la app o el patrón de escaneo quedó obsoleto).
    expect(emitted.length).toBeGreaterThan(0);

    const families = HANDLED_CALLBACK_FAMILIES.map((f) => f.family);
    for (const raw of emitted) {
      // 'weblogin:${code}' → familia 'weblogin:'; 'lic:approve:${c}'
      // → familia 'lic:approve:'. Un prefijo desconocido = botón que
      // se renderiza pero cuyo click no tiene handler.
      const family = families.find((f) => raw.startsWith(f));
      expect(family, `callback_data «${raw}» sin familia manejada (families: ${families.join(', ')})`).toBeTruthy();
    }

    // Las anclas del handler siguen vivas en el fuente de la ruta.
    for (const { family, routeAnchor } of HANDLED_CALLBACK_FAMILIES) {
      expect(
        routeAnchor.test(ROUTE_SRC),
        `La familia «${family}» no tiene ancla de manejo en la ruta (regex ${routeAnchor})`
      ).toBe(true);
    }
  });
});
