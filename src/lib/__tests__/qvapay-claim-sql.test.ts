// ============================================
// TEST - P0-2: contrato del SQL del claim de qvapay_charges
// ============================================
// 5ª verificación externa (2026-11-25): el INSERT del claim usaba
// columnas snake_case inexistentes (transaction_uuid, user_id,
// created_at) sobre la tabla camelCase de la migración y omitía "id"
// (NOT NULL sin DEFAULT de BD). PostgreSQL rechazaba el INSERT con
// 42703/23502 y el claim JAMÁS persistía: el pago se cobraba y la
// licencia no se entregaba. Los mocks de los tests existentes aceptan
// cualquier SQL, así que la suite estaba verde con el cobro roto.
//
// Este test ata el SQL del fuente con la migración REAL:
//   1. Busca todo INSERT INTO "qvapay_charges" en src/ (fuente viva,
//      excluye generated y tests).
//   2. Comprueba que usa identificadores entre comillas dobles.
//   3. Comprueba que TODAS las columnas del INSERT existen en el
//      CREATE TABLE de la migración.
//   4. Comprueba que incluye "id" (sin DEFAULT de BD, la app debe
//      generarlo).
//   5. Comprueba que el ON CONFLICT apunta al índice unique real
//      ("transactionUuid").
// No sustituye a un test de integración con PostgreSQL real (deuda
// declarada); atrapa, determinísticamente, la clase exacta del P0-2.
// ============================================
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';

const ROOT = resolve(__dirname, '../../..');
const MIGRATION = join(ROOT, 'prisma/migrations/20261108120000_qvapay_charges/migration.sql');

/** Recorre src/ devolviendo archivos .ts/.tsx (sin generated ni tests). */
function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'generated' || entry === '__tests__' || entry.startsWith('.')) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

/** Columnas declaradas en el CREATE TABLE de la migración. */
function migrationColumns(): Set<string> {
  const sql = readFileSync(MIGRATION, 'utf-8');
  const m = sql.match(/CREATE TABLE "qvapay_charges" \(([\s\S]*?)\n\);/);
  expect(m, 'la migración debe crear la tabla qvapay_charges').toBeTruthy();
  const cols = (m![1].match(/"(id|transactionUuid|userId|createdAt)"/g) ?? []).map((c) => c.replace(/"/g, ''));
  return new Set(cols);
}

/** Extrae cada INSERT INTO "qvapay_charges" ... ; del fuente dado. */
function extractInserts(source: string): { columns: string[]; conflict: string | null }[] {
  const inserts: { columns: string[]; conflict: string | null }[] = [];
  const re = /INSERT INTO "qvapay_charges"\s*\(([^)]*)\)([^;]*);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    const columns = m[1]
      .split(',')
      .map((c) => c.trim().replace(/^"|"$/g, ''))
      .filter(Boolean);
    const conflict = m[2].match(/ON CONFLICT \("?([A-Za-z]+)"?\)/)?.[1] ?? null;
    inserts.push({ columns, conflict });
  }
  return inserts;
}

describe('P0-2: contrato del SQL del claim de qvapay_charges', () => {
  it('la migración define las columnas camelCase + unique en transactionUuid', () => {
    const cols = migrationColumns();
    expect([...cols].sort()).toEqual(['createdAt', 'id', 'transactionUuid', 'userId']);
    const sql = readFileSync(MIGRATION, 'utf-8');
    expect(sql).toContain('CREATE UNIQUE INDEX "qvapay_charges_transactionUuid_key"');
    // id sin DEFAULT de BD: la app DEBE generarlo en el INSERT
    expect(sql).not.toMatch(/"id"\s+TEXT[^,]*DEFAULT/);
  });

  it('todo INSERT del fuente usa columnas existentes, incluye "id" y ON CONFLICT correcto', () => {
    const files = walk(join(ROOT, 'src'));
    const found: { file: string; columns: string[]; conflict: string | null }[] = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf-8');
      for (const ins of extractInserts(src)) {
        found.push({ file: f, ...ins });
      }
    }
    // El claim existe (si no, el test avisa de que se perdió la idempotencia)
    expect(found.length).toBeGreaterThanOrEqual(1);
    const table = migrationColumns();
    for (const ins of found) {
      // todas las columnas del INSERT existen en la tabla real
      for (const col of ins.columns) {
        expect(table.has(col), `${ins.file}: columna "${col}" no existe en la migración`).toBe(true);
      }
      // id se genera en la app (la BD no tiene default)
      expect(
        ins.columns.includes('id'),
        `${ins.file}: el INSERT debe incluir "id" (TEXT NOT NULL sin DEFAULT en BD)`
      ).toBe(true);
      // el conflicto apunta al índice unique real
      expect(ins.conflict, `${ins.file}: ON CONFLICT debe apuntar a transactionUuid`).toBe('transactionUuid');
    }
  });

  it('no queda INSERT sin comillas contra qvapay_charges', () => {
    const files = walk(join(ROOT, 'src'));
    const stripComments = (src: string) =>
      // quita comentarios: transaction_uuid aparece en docs y como
      // campo del evento de la API de QvaPay (event.transaction_uuid),
      // que no es columna de la tabla
      src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const f of files) {
      const src = stripComments(readFileSync(f, 'utf-8'));
      // INSERT INTO qvapay_charges sin comillas: PostgreSQL lo aceptaría
      // como tabla (case-insensitive sin comillas NO aplica: sin comillas
      // dobles el identificador se resuelve en minúsculas y falla igual,
      // pero el INSERT sin comillas delata columnas snake_case)
      expect(src, `${f}: usa INSERT INTO qvapay_charges sin comillas`).not.toMatch(
        /INSERT INTO qvapay_charges\s*\(/
      );
    }
  });
});
