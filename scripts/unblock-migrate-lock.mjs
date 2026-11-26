// ============================================
// DESBLOQUEO DEL ADVISORY LOCK DEL MIGRATE - PalomaGest v4.4.0
// ============================================
// El lock pg_advisory_lock(72707369) de prisma migrate quedó varado
// en una conexión de SERVIDOR del pooler de Neon (pgbouncer, modo
// transacción): el migrate de un deploy anterior lo "liberó" en una
// sesión distinta a la que lo adquirió, y la sesión portadora nunca
// termina (el pool la reutiliza para queries de la app). Cada build
// nuevo hereda el lock bloqueado → P1002 en 10 s, para siempre.
//
// Fix quirúrgico: localizar la(s) sesión(es) que retienen el lock y
// terminarlas (pg_terminate_backend). PgBouncer reconecta esa
// conexión de servidor por su cuenta; la app no se entera.
//
// Fix estructural (en el repo, no aquí): el migrate del build pasa a
// usar DATABASE_URL_MIGRATIONS (endpoint DIRECTO de Neon, sin
// -pooler), donde los advisory locks de sesión son seguros.
//
// Uso: node scripts/unblock-migrate-lock.mjs   (idempotente)
// ============================================
import { Client } from 'pg';
import { readFileSync } from 'node:fs';

const MIGRATE_LOCK_KEY = 72707369; // llave fija de prisma migrate

function resolveUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const env = readFileSync('/home/z/my-project/.env-diag', 'utf8');
    const m = env.match(/DATABASE_URL=(.*)/);
    if (m) return m[1].trim();
  } catch { /* sin archivo */ }
  return null;
}

const url = resolveUrl();
if (!url) {
  console.error('[unblock] sin DATABASE_URL');
  process.exit(1);
}

const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });

try {
  await c.connect();

  // ¿Alguien retiene el advisory lock del migrate?
  const { rows: holders } = await c.query(
    `SELECT pid, locktype, mode, granted
     FROM pg_locks
     WHERE locktype = 'advisory' AND classid::bigint = 0
       AND objid::bigint = $1`,
    [MIGRATE_LOCK_KEY]
  );

  if (holders.length === 0) {
    console.log('[unblock] el advisory lock está LIBRE — nada que hacer');
  } else {
    for (const h of holders) {
      // Datos de la sesión antes de matarla (auditoría en el log)
      const { rows: info } = await c.query(
        `SELECT pid, usename, application_name, state,
                to_char(state_change, 'HH24:MI:SS') AS state_change,
                left(query, 60) AS query
         FROM pg_stat_activity WHERE pid = $1`,
        [h.pid]
      );
      const s = info[0] ?? {};
      console.log(
        `[unblock] terminando PID ${h.pid} (${s.usename}/${s.application_name}, ${s.state}) ` +
        `— retiene el advisory lock del migrate`
      );
      await c.query('SELECT pg_terminate_backend($1)', [h.pid]);
    }
    // Espera breve: el lock se libera cuando la sesión muere
    await new Promise((r) => setTimeout(r, 1000));
  }

  // Verificación: ¿libre ahora?
  const { rows: check } = await c.query(
    'SELECT pg_try_advisory_lock($1) AS got',
    [MIGRATE_LOCK_KEY]
  );
  if (check[0].got) {
    await c.query('SELECT pg_advisory_unlock($1)', [MIGRATE_LOCK_KEY]);
    console.log('[unblock] verificado: el lock está LIBRE (adquirido y liberado en prueba)');
  } else {
    console.log('[unblock] ATENCIÓN: sigue retenido — revisar pg_locks de nuevo');
    process.exitCode = 1;
  }
} catch (e) {
  console.error('[unblock] error:', e.message);
  process.exitCode = 1;
} finally {
  await c.end().catch(() => {});
}
