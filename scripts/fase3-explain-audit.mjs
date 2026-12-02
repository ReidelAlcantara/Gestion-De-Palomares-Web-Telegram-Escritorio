// ============================================
// FASE 3 (ítems 4-5 del informe §7): EXPLAIN ANALYZE real
// ============================================
// Genera la evidencia de índices compuestos "según planes reales, no
// por intuición" (PG-22). CORRE SOBRE UNA RAMA AISLADA DE NEON — NUNCA
// sobre la BD de producción:
//
//   DATABASE_URL='<uri-de-la-rama>' node scripts/fase3-explain-audit.mjs seed
//   DATABASE_URL='<uri-de-la-rama>' node scripts/fase3-explain-audit.mjs before
//   DATABASE_URL='<uri-de-la-rama>' node scripts/fase3-explain-audit.mjs after
//   DATABASE_URL='<uri-de-la-rama>' node scripts/fase3-explain-audit.mjs cleanup
//
// Volumen sintético (matriz de aceptación del informe: "usuario con
// 10.000 registros sintéticos" + ruido de otros usuarios para que el
// planificador decida con tablas GRANDES, no con la beta actual):
//   - Usuario auditado: 500 palomas, 12.000 capturas (~3 años),
//     3.000 tratamientos, 6.000 transacciones, 1.200 reproducciones.
//   - Ruido: 40 usuarios con 2.500 palomas, 100.000 capturas,
//     15.000 tratamientos, 40.000 transacciones, 10.000 reproducciones.
//
// `before`/`after` ejecutan EXPLAIN (ANALYZE, BUFFERS) de las 5
// familias del informe (capturas, tratamientos, transacciones,
// reproducciones, sync) + counts del dashboard + groupBys de
// estadísticas, y reportan el plan y el tiempo de ejecución de cada una.
// ============================================
import { Client } from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('[fase3-audit] falta DATABASE_URL (debe apuntar a la RAMA de auditoría, no a producción)');
  process.exit(1);
}

const OWNER = 'af3-owner';
const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });

const q = (title, sql, params = []) =>
  c.query(sql, params).then((r) => {
    console.log(`\n=== ${title} ===`);
    if (r.rows.length === 0) { console.log('(vacío)'); return; }
    for (const row of r.rows) {
      const line = Object.values(row).join(' | ');
      console.log(String(line).replace(/\s+/g, ' '));
    }
  });

async function explain(title, sql, params = []) {
  const r = await c.query(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`, params);
  console.log(`\n=== ${title} ===`);
  for (const row of r.rows) console.log(row['QUERY PLAN']);
}

// ============================================
// SEED — volumen sintético (idempotente: cleanup antes si existía)
// ============================================
async function seed() {
  const dup = await c.query('SELECT id FROM users WHERE id = $1', [OWNER]);
  if (dup.rows.length > 0) {
    console.log('[seed] el usuario de auditoría ya existe — ejecute cleanup antes de repetir seed');
    return;
  }
  console.log('[seed] iniciando…');

  // Usuario auditado + ruido
  await c.query(
    `INSERT INTO users (id, username, "telegramId", "createdAt", "updatedAt")
     VALUES ($1, 'audit-f3-owner', NULL, now() - interval '4 years', now())`,
    [OWNER],
  );
  await c.query(
    `INSERT INTO users (id, username, "telegramId", "createdAt", "updatedAt")
     SELECT 'af3-noise-' || g, 'af3-noise-' || g, NULL, now() - interval '3 years', now()
     FROM generate_series(1, 40) g`,
  );

  // Palomas: 500 propias + 2.500 de ruido (todas ACTIVE)
  await c.query(
    `INSERT INTO pigeons (id, "userId", name, color, sex, role, status, "createdAt", "updatedAt")
     SELECT 'af3-p-' || lpad(g::text, 5, '0'), $1,
            'Audit ' || g,
            (ARRAY['Azul','Rojo','Negro','Gris','Pardo'])[1 + (g % 5)],
            CASE g % 2 WHEN 0 THEN 'MALE'::"Sex" ELSE 'FEMALE'::"Sex" END,
            'CAPTURE'::"PigeonRole", 'ACTIVE'::"PigeonStatus",
            now() - ((g % 1460) * interval '1 day'),
            now() - ((g % 1460) * interval '1 day')
     FROM generate_series(1, 500) g`,
    [OWNER],
  );
  await c.query(
    `INSERT INTO pigeons (id, "userId", name, color, sex, role, status, "createdAt", "updatedAt")
     SELECT 'af3-np-' || lpad(g::text, 6, '0'), 'af3-noise-' || (1 + (g % 40)),
            'Noise ' || g, 'Azul',
            CASE g % 2 WHEN 0 THEN 'MALE'::"Sex" ELSE 'FEMALE'::"Sex" END,
            'CAPTURE'::"PigeonRole", 'ACTIVE'::"PigeonStatus",
            now() - ((g % 1095) * interval '1 day'),
            now() - ((g % 1095) * interval '1 day')
     FROM generate_series(1, 2500) g`,
  );

  // Capturas: 12.000 propias (~3 años) + 100.000 de ruido
  await c.query(
    `INSERT INTO captures (id, "userId", "capturerPigeonId", "capturedName", "capturedColor", "capturedSex",
                           "ringNumber", "captureDate", "weatherConditions", "createdAt", "updatedAt")
     SELECT 'af3-c-' || lpad(g::text, 6, '0'), $1,
            'af3-p-' || lpad(((g % 500) + 1)::text, 5, '0'),
            'Capturada ' || g, 'Gris',
            CASE g % 2 WHEN 0 THEN 'MALE'::"Sex" ELSE 'FEMALE'::"Sex" END,
            CASE WHEN g % 3 = 0 THEN 'CU-2026-' || lpad(g::text, 4, '0') ELSE NULL END,
            now() - ((random() * 1095) * interval '1 day'),
            (ARRAY['Despejado','Nublado','Lluvia','Viento'])[1 + (g % 4)],
            now() - ((random() * 1095) * interval '1 day'),
            now() - ((random() * 1095) * interval '1 day')
     FROM generate_series(1, 12000) g`,
    [OWNER],
  );
  await c.query(
    `INSERT INTO captures (id, "userId", "capturerPigeonId", "capturedName", "capturedColor", "capturedSex",
                           "ringNumber", "captureDate", "weatherConditions", "createdAt", "updatedAt")
     SELECT 'af3-nc-' || lpad(g::text, 7, '0'), 'af3-noise-' || (1 + (g % 40)),
            'af3-np-' || lpad(((g % 2500) + 1)::text, 6, '0'),
            'Noise cap ' || g, 'Gris', 'MALE'::"Sex", NULL,
            now() - ((random() * 1095) * interval '1 day'), 'Despejado',
            now() - ((random() * 1095) * interval '1 day'),
            now() - ((random() * 1095) * interval '1 day')
     FROM generate_series(1, 100000) g`,
  );

  // Tratamientos: 3.000 propios + 60 VIGENTES hoy + 15.000 de ruido
  await c.query(
    `INSERT INTO treatments (id, "userId", disease, medication, dosage, frequency,
                             "startDate", "endDate", duration, "isAllLoft", "createdAt", "updatedAt")
     SELECT 'af3-t-' || lpad(g::text, 6, '0'), $1,
            (ARRAY['Coccidiosis','Tricomoniasis','Salmonelosis','Ornitosis','Ácaros'])[1 + (g % 5)],
            'Med ' || g, '1 ml/L', 'Cada 12 h',
            now() - ((90 + (g % 1000)) * interval '1 day'),
            now() - ((60 + (g % 1000)) * interval '1 day'),
            30, false,
            now() - ((90 + (g % 1000)) * interval '1 day'),
            now() - ((60 + (g % 1000)) * interval '1 day')
     FROM generate_series(1, 3000) g`,
    [OWNER],
  );
  await c.query(
    `INSERT INTO treatments (id, "userId", disease, medication, dosage, frequency,
                             "startDate", "endDate", duration, "isAllLoft", "createdAt", "updatedAt")
     SELECT 'af3-tv-' || lpad(g::text, 4, '0'), $1, 'Vigente', 'Med vigente', '1 ml/L', 'Cada 24 h',
            now() - (g * interval '1 day'), now() + (g * interval '1 day'), 2 * g, false,
            now() - (g * interval '1 day'), now() - (g * interval '1 hour')
     FROM generate_series(1, 60) g`,
    [OWNER],
  );
  await c.query(
    `INSERT INTO treatments (id, "userId", disease, medication, dosage, frequency,
                             "startDate", "endDate", duration, "isAllLoft", "createdAt", "updatedAt")
     SELECT 'af3-nt-' || lpad(g::text, 6, '0'), 'af3-noise-' || (1 + (g % 40)),
            'Coccidiosis', 'Med', '1 ml/L', 'Cada 12 h',
            now() - ((random() * 1095) * interval '1 day'),
            now() - ((random() * 1095) * interval '1 day'), 30, false,
            now() - ((random() * 1095) * interval '1 day'),
            now() - ((random() * 1095) * interval '1 day')
     FROM generate_series(1, 15000) g`,
  );

  // Transacciones: 6.000 propias + 40.000 de ruido
  await c.query(
    `INSERT INTO transactions (id, "userId", type, "itemType", value, "pigeonName", "articleName",
                               "createdAt", "updatedAt")
     SELECT 'af3-x-' || lpad(g::text, 6, '0'), $1,
            CASE g % 2 WHEN 0 THEN 'SALE'::"TransactionType" ELSE 'PURCHASE'::"TransactionType" END,
            CASE g % 3 WHEN 0 THEN 'ARTICLE'::"ItemType" ELSE 'PIGEON'::"ItemType" END,
            round((random() * 400 + 10)::numeric, 2),
            CASE WHEN g % 3 = 0 THEN NULL ELSE 'Paloma venta ' || g END,
            CASE WHEN g % 3 = 0 THEN 'Artículo ' || g ELSE NULL END,
            now() - ((random() * 1095) * interval '1 day'),
            now() - ((random() * 1095) * interval '1 day')
     FROM generate_series(1, 6000) g`,
    [OWNER],
  );
  await c.query(
    `INSERT INTO transactions (id, "userId", type, "itemType", value, "createdAt", "updatedAt")
     SELECT 'af3-nx-' || lpad(g::text, 7, '0'), 'af3-noise-' || (1 + (g % 40)),
            CASE g % 2 WHEN 0 THEN 'SALE'::"TransactionType" ELSE 'PURCHASE'::"TransactionType" END, 'PIGEON',
            round((random() * 400 + 10)::numeric, 2),
            now() - ((random() * 1095) * interval '1 day'),
            now() - ((random() * 1095) * interval '1 day')
     FROM generate_series(1, 40000) g`,
  );

  // Reproducciones: 1.200 propias + 10.000 de ruido
  await c.query(
    `INSERT INTO breedings (id, "userId", "maleId", "femaleId", state, "expectedHatchDate",
                            "createdAt", "updatedAt")
     SELECT 'af3-b-' || lpad(g::text, 6, '0'), $1,
            'af3-p-' || lpad(((g % 500) + 1)::text, 5, '0'),
            'af3-p-' || lpad((((g + 1) % 500) + 1)::text, 5, '0'),
            (ARRAY['COMPLETED'::"BreedingState",'COMPLETED'::"BreedingState",'FAILED'::"BreedingState",'CROSS_REGISTERED'::"BreedingState",'EGGS_LAID'::"BreedingState",'INCUBATING'::"BreedingState",'CHICKS_BORN'::"BreedingState"])[1 + (g % 7)],
            now() + (((g % 30) - 15) * interval '1 day'),
            now() - ((random() * 1095) * interval '1 day'),
            now() - ((random() * 1095) * interval '1 day')
     FROM generate_series(1, 1200) g`,
    [OWNER],
  );
  await c.query(
    `INSERT INTO breedings (id, "userId", "maleId", "femaleId", state, "createdAt", "updatedAt")
     SELECT 'af3-nb-' || lpad(g::text, 6, '0'), 'af3-noise-' || (1 + (g % 40)),
            'af3-np-' || lpad(((g % 2500) + 1)::text, 6, '0'),
            'af3-np-' || lpad((((g + 1) % 2500) + 1)::text, 6, '0'),
            'COMPLETED'::"BreedingState",
            now() - ((random() * 1095) * interval '1 day'),
            now() - ((random() * 1095) * interval '1 day')
     FROM generate_series(1, 10000) g`,
  );

  // Estadísticas frescas para el planificador
  await c.query('ANALYZE');
  const counts = await c.query(
    `SELECT (SELECT count(*) FROM captures) AS captures,
            (SELECT count(*) FROM transactions) AS transactions,
            (SELECT count(*) FROM treatments) AS treatments,
            (SELECT count(*) FROM breedings) AS breedings,
            (SELECT count(*) FROM pigeons) AS pigeons`,
  );
  console.log('[seed] listo:', JSON.stringify(counts.rows[0]));
}

// ============================================
// CLEANUP — borra TODO lo sintético (filas af3-* y usuarios af3-*)
// ============================================
async function cleanup() {
  await c.query(`DELETE FROM captures WHERE id LIKE 'af3-%'`);
  await c.query(`DELETE FROM transactions WHERE id LIKE 'af3-%'`);
  await c.query(`DELETE FROM treatments WHERE id LIKE 'af3-%'`);
  await c.query(`DELETE FROM breedings WHERE id LIKE 'af3-%'`);
  await c.query(`DELETE FROM pigeons WHERE id LIKE 'af3-%'`);
  await c.query(`DELETE FROM users WHERE id LIKE 'af3-%'`);
  await c.query('ANALYZE');
  console.log('[cleanup] filas sintéticas eliminadas');
}

// ============================================
// SUITE EXPLAIN — las consultas reales de las 5 familias
// ============================================
async function suite() {
  // Fila de referencia para el cursor (última de la página 1 de capturas)
  const ref = await c.query(
    `SELECT "captureDate", id FROM captures WHERE "userId" = $1 AND "deletedAt" IS NULL
     ORDER BY "captureDate" DESC, id DESC LIMIT 1 OFFSET 99`,
    [OWNER],
  );
  const cursorDate = ref.rows[0].captureDate;
  const cursorId = ref.rows[0].id;

  await explain(
    '1. Capturas — página 1 (listado, LIMIT 100, captureDate DESC id DESC)',
    `SELECT "id","capturedName","capturedColor","capturedSex","ringNumber","captureDate","weatherConditions","createdAt"
     FROM captures WHERE "userId" = $1 AND "deletedAt" IS NULL
     ORDER BY "captureDate" DESC, id DESC LIMIT 100`,
    [OWNER],
  );

  await explain(
    '2. Capturas — página profunda por CURSOR (página 50, keyset)',
    `SELECT "id","capturedName","capturedColor","capturedSex","ringNumber","captureDate","weatherConditions","createdAt"
     FROM captures WHERE "userId" = $1 AND "deletedAt" IS NULL
       AND ("captureDate" < $2 OR ("captureDate" = $2 AND id < $3))
     ORDER BY "captureDate" DESC, id DESC LIMIT 100`,
    [OWNER, cursorDate, cursorId],
  );

  await explain(
    '3. Capturas — count del mes (dashboard capturesThisMonth)',
    `SELECT count(*) FROM captures
     WHERE "userId" = $1 AND "deletedAt" IS NULL AND "captureDate" >= date_trunc('month', now())`,
    [OWNER],
  );

  await explain(
    '4. Tratamientos — página 1 (listado, createdAt DESC id DESC)',
    `SELECT "id","disease","medication","dosage","frequency","startDate","endDate","duration","isAllLoft","createdAt"
     FROM treatments WHERE "userId" = $1 AND "deletedAt" IS NULL
     ORDER BY "createdAt" DESC, id DESC LIMIT 100`,
    [OWNER],
  );

  await explain(
    '5. Tratamientos — vigentes hoy (dashboard activeTreatments)',
    `SELECT count(*) FROM treatments
     WHERE "userId" = $1 AND "deletedAt" IS NULL
       AND "startDate" <= now() AND "endDate" >= now()`,
    [OWNER],
  );

  await explain(
    '6. Transacciones — página 1 (listado, createdAt DESC id DESC)',
    `SELECT "id","type","itemType","value","pigeonName","articleName","createdAt"
     FROM transactions WHERE "userId" = $1 AND "deletedAt" IS NULL
     ORDER BY "createdAt" DESC, id DESC LIMIT 100`,
    [OWNER],
  );

  await explain(
    '7. Transacciones — resumen por tipo (groupBy + sum)',
    `SELECT type, count(*) AS n, sum(value) AS total FROM transactions
     WHERE "userId" = $1 AND "deletedAt" IS NULL GROUP BY type`,
    [OWNER],
  );

  await explain(
    '8. Transacciones — mayor venta (findFirst orderBy value desc)',
    `SELECT "value","pigeonName","articleName" FROM transactions
     WHERE "userId" = $1 AND "deletedAt" IS NULL AND type = 'SALE'
     ORDER BY value DESC LIMIT 1`,
    [OWNER],
  );

  await explain(
    '9. Transacciones — tendencia mensual 6 meses (date_trunc)',
    `SELECT date_trunc('month', "createdAt") AS month, type, sum(value) AS total
     FROM transactions
     WHERE "userId" = $1 AND "deletedAt" IS NULL AND "createdAt" >= now() - interval '6 months'
     GROUP BY 1, 2`,
    [OWNER],
  );

  await explain(
    '10. Reproducciones — página 1 (listado, createdAt DESC id DESC)',
    `SELECT "id","maleId","femaleId","state","createdAt","updatedAt"
     FROM breedings WHERE "userId" = $1 AND "deletedAt" IS NULL
     ORDER BY "createdAt" DESC, id DESC LIMIT 100`,
    [OWNER],
  );

  await explain(
    '11. Reproducciones — activas + eclosiones 7 días (dashboard)',
    `SELECT count(*) FROM breedings
     WHERE "userId" = $1 AND "deletedAt" IS NULL
       AND state IN ('CROSS_REGISTERED','EGGS_LAID','INCUBATING','CHICKS_BORN')
       AND "expectedHatchDate" >= date_trunc('day', now())
       AND "expectedHatchDate" <= date_trunc('day', now()) + interval '7 days'`,
    [OWNER],
  );

  await explain(
    '12. Palomas — página 1 (listado, createdAt DESC id DESC)',
    `SELECT "id","name","color","sex","role","status","createdAt"
     FROM pigeons WHERE "userId" = $1 AND "deletedAt" IS NULL
     ORDER BY "createdAt" DESC, id DESC LIMIT 100`,
    [OWNER],
  );

  await explain(
    '13. Palomas — KPI activas (dashboard activePigeons)',
    `SELECT count(*) FROM pigeons
     WHERE "userId" = $1 AND "deletedAt" IS NULL AND status = 'ACTIVE'`,
    [OWNER],
  );

  await explain(
    '14. SYNC PULL — delta keyset capturas (updatedAt > since, LIMIT 500)',
    `SELECT "id","capturedName","captureDate","createdAt","updatedAt","deletedAt"
     FROM captures WHERE "userId" = $1 AND "updatedAt" > now() - interval '1 day'
     ORDER BY "updatedAt" ASC, id ASC LIMIT 500`,
    [OWNER],
  );

  await explain(
    '15. SYNC PULL — delta keyset transacciones (updatedAt > since, LIMIT 500)',
    `SELECT "id","type","itemType","value","createdAt","updatedAt","deletedAt"
     FROM transactions WHERE "userId" = $1 AND "updatedAt" > now() - interval '1 day'
     ORDER BY "updatedAt" ASC, id ASC LIMIT 500`,
    [OWNER],
  );

  await explain(
    '16. Estadísticas — groupBy sexo (palomas del usuario)',
    `SELECT sex, count(*) FROM pigeons WHERE "userId" = $1 AND "deletedAt" IS NULL GROUP BY sex`,
    [OWNER],
  );

  await explain(
    '17. Estadísticas — top captores (groupBy + ORDER BY count DESC LIMIT 5)',
    `SELECT "capturerPigeonId", count(*) AS n FROM captures
     WHERE "userId" = $1 AND "deletedAt" IS NULL
     GROUP BY "capturerPigeonId" ORDER BY n DESC LIMIT 5`,
    [OWNER],
  );
}

// ============================================
// ÍNDICES CANDIDATOS (se validan con before/after)
// ============================================
async function after() {
  console.log('[after] creando el set final de índices compuestos…');
  // Listados/cursor: (userId, columna de orden, id) — elimina el caminar
  // cruzado por filas de OTROS usuarios vía el índice global de fecha
  // (922-975 buffers → ~10) y el top-N sort por usuario
  await c.query(`CREATE INDEX IF NOT EXISTS captures_userId_captureDate_id_idx
                 ON captures ("userId", "captureDate", id)`);
  await c.query(`CREATE INDEX IF NOT EXISTS transactions_userId_createdAt_id_idx
                 ON transactions ("userId", "createdAt", id)`);
  await c.query(`CREATE INDEX IF NOT EXISTS treatments_userId_createdAt_id_idx
                 ON treatments ("userId", "createdAt", id)`);
  await c.query(`CREATE INDEX IF NOT EXISTS breedings_userId_createdAt_id_idx
                 ON breedings ("userId", "createdAt", id)`);
  await c.query(`CREATE INDEX IF NOT EXISTS pigeons_userId_createdAt_id_idx
                 ON pigeons ("userId", "createdAt", id)`);
  // Mayor venta/compra: top-1 directo por índice (antes: bitmap de todas
  // las filas del usuario + top-N sort)
  await c.query(`CREATE INDEX IF NOT EXISTS transactions_userId_type_value_idx
                 ON transactions ("userId", type, value DESC)`);
  // Los (userId) sueltos quedan SUBSUMIDOS por el prefijo izquierdo de los
  // compuestos: se retiran para no pagar su coste de escritura
  await c.query(`DROP INDEX IF EXISTS captures_userId_idx`);
  await c.query(`DROP INDEX IF EXISTS transactions_userId_idx`);
  await c.query(`DROP INDEX IF EXISTS treatments_userId_idx`);
  await c.query(`DROP INDEX IF EXISTS breedings_userId_idx`);
  await c.query(`DROP INDEX IF EXISTS pigeons_userId_idx`);
  await c.query('ANALYZE');
  console.log('[after] índices finales creados y estadísticas refrescadas — suite de nuevo:');
  await suite();
}

// ============================================
const action = process.argv[2];
try {
  await c.connect();
  if (action === 'seed') await seed();
  else if (action === 'before') await suite();
  else if (action === 'after') await after();
  else if (action === 'cleanup') await cleanup();
  else {
    console.error('uso: node scripts/fase3-explain-audit.mjs seed|before|after|cleanup');
    process.exit(1);
  }
  await c.end();
} catch (e) {
  console.error('[fase3-audit] ERROR:', e.message);
  process.exit(1);
}
