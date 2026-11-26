// ============================================
// DIAGNÓSTICO DE BD (READ-ONLY) - PalomaGest
// ============================================
// Inspecciona el estado real de la BD de producción para diagnosticar
// fallos de `prisma migrate deploy` (P1002 por advisory lock):
//   1. Locks de asesoría activos (¿quién retiene 72707369?)
//   2. Sesiones vivas en pg_stat_activity (culpables y zombis)
//   3. Estado de _prisma_migrations (qué se aplicó / quedó a medias)
//   4. Esquema: ¿existen shareToken / pigeon_photos ya?
//   5. Prueba no bloqueante del advisory lock del migrate
//
// Lee DATABASE_URL de /home/z/my-project/.env-diag (chmod 600, fuera
// del repo) o de process.env. NO imprime credenciales.
// Uso: node scripts/diag-db.mjs
// ============================================
import { Client } from 'pg';
import { readFileSync } from 'node:fs';

function resolveUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const env = readFileSync('/home/z/my-project/.env-diag', 'utf8');
    const m = env.match(/DATABASE_URL=(.*)/);
    if (m) return m[1].trim();
  } catch { /* sin archivo de diagnóstico */ }
  return null;
}

const url = resolveUrl();
if (!url) {
  console.error('[diag] sin DATABASE_URL (env o /home/z/my-project/.env-diag)');
  process.exit(1);
}

const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });

const q = (title, sql) =>
  c.query(sql).then((r) => {
    console.log(`\n=== ${title} ===`);
    if (r.rows.length === 0) { console.log('(vacío)'); return; }
    console.table(r.rows);
  });

try {
  await c.connect();

  await q(
    'Advisory locks',
    `SELECT pid, locktype, classid::bigint AS lock_key, mode, granted
     FROM pg_locks WHERE locktype = 'advisory'`
  );

  await q(
    'Sesiones (excluyendo la mía)',
    `SELECT pid, usename, application_name, client_addr::text AS client,
            state,
            to_char(xact_start, 'HH24:MI:SS') AS xact_start,
            to_char(query_start, 'HH24:MI:SS') AS query_start,
            to_char(state_change, 'HH24:MI:SS') AS state_change,
            left(query, 70) AS query
     FROM pg_stat_activity
     WHERE pid <> pg_backend_pid()
     ORDER BY query_start NULLS LAST`
  );

  await q(
    '_prisma_migrations',
    `SELECT migration_name,
            CASE WHEN finished_at IS NOT NULL THEN 'aplicada' ELSE 'EN CURSO' END AS estado,
            rolled_back_at IS NOT NULL AS rolled_back,
            applied_steps_count
     FROM _prisma_migrations
     ORDER BY started_at`
  );

  await q(
    'Columnas nuevas en pigeons',
    `SELECT column_name FROM information_schema.columns
     WHERE table_name = 'pigeons' AND column_name IN ('shareToken', 'ringNumber')`
  );

  await q(
    'Tabla pigeon_photos',
    `SELECT to_regclass('public.pigeon_photos') AS existe`
  );

  // Prueba no bloqueante del lock del migrate (se libera al instante)
  const { rows } = await c.query('SELECT pg_try_advisory_lock(72707369) AS got');
  if (rows[0].got) {
    await c.query('SELECT pg_advisory_unlock(72707369)');
    console.log('\n=== pg_try_advisory_lock(72707369) === LIBRE (nadie lo retiene)');
  } else {
    console.log('\n=== pg_try_advisory_lock(72707369) === RETENIDO por otra sesión');
  }
} catch (e) {
  console.error('[diag] error:', e.message);
  process.exitCode = 1;
} finally {
  await c.end().catch(() => {});
}
