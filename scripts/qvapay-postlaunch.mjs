// ============================================
// SCRIPT: QvaPay post-lanzamiento (F9) - PalomaGest v4.23.0
// ============================================
// Plan maestro docs/plan-qvapay-miniapps.md §7-Fase 9: monitorizar
// (pagos, conversión Free→Pro, salud) y contabilidad (registrar cada
// cobro para el cierre fiscal). Dos modos:
//
//   node scripts/qvapay-postlaunch.mjs metrics
//     → resumen semanal para el dueño (usuarios por identidad, sesiones
//       activas + DAU/WAU por plataforma, licencias, conversión
//       Free→Pro, cobros 7d/totales con importe, salud del sistema).
//       Opcional: --notify → lo envía por Telegram al admin.
//
//   node scripts/qvapay-postlaunch.mjs accounting [--month 2026-11]
//     → CSV de los cobros del mes (todas las vías: QVAPAY / STARS /
//       MANUAL) para conciliar con el panel de QvaPay y el cierre
//       fiscal. --month por defecto = mes ANTERIOR al actual (el día 1
//       cierra el mes recién terminado). Opcional: --notify → resumen
//       por Telegram; --out archivo.csv → además de stdout.
//
// SEGURIDAD (lección del hardening de fases 1-4): la sesión se abre
// READ ONLY por construcción — `SET SESSION CHARACTERISTICS AS
// TRANSACTION READ ONLY` tras conectar. Un script de métricas/contable
// NO puede escribir ni por error, aunque alguien edite un SELECT a
// futuro. Solo toca la BD que diga DATABASE_URL (o NEON_DATABASE_URL,
// el nombre del secret de CI).
//
// IMPORTES: desde v4.23.0 cada cobro nuevo queda registrado con su
// importe+moneda en el reclamo (qvapay_charges). Los cobros HISTÓRICOS
// (previos a v4.23.0, importe NULL) se reconstruyen con el precio DE
// ENTONCES (HISTORICO — la era 4-qUSD terminó el 2026-12-02) y quedan
// marcados "histórico" en el CSV — el
// registro fiscal nunca recalcula el pasado con el precio del presente.
//
// Precios espejo de src/lib/pricing.ts (fuente única) — el test
// qvapay-postlaunch.test.ts ata ambos para que no diverjan.
// ============================================

import { writeFileSync } from 'fs';
import { resolve } from 'path';
import { fileURLToPath } from 'url';

// ── Precios espejo de src/lib/pricing.ts (la validación del webhook
// usa exactamente estos valores; el test los ata contra la fuente) ──
export const PRECIOS = {
  QUSD: 1.0, // Pro anual en QvaPay (qUSD 1:1 USD)
  STARS: 50, // Pro anual en Telegram Stars
  CUP: 500, // Pro anual manual (tarifa fija del dueño)
};

// Precios de la era ANTERIOR (v4.8.0→v4.24.0, 27-11 → 02-12-2026) —
// espejo de LEGACY_* de pricing.ts (el test ata ambos). Se usan SOLO
// para reconstruir cobros HISTÓRICOS (importe NULL, previos a
// v4.23.0, o priceCup sin registrar): el importe de entonces.
export const HISTORICO = {
  QUSD: 4.0,
  STARS: 200,
  CUP: 1000,
};

// Equivalencia informativa a USD para el cierre fiscal (pricing.ts:
// Stars ≈ 100⭐=$1.99 → 200⭐≈$3.98; CUP tasa informal ≈ 250/USD)
export const USD_EQUIV = {
  QUSD: (n) => n, // 1:1 por diseño de la plataforma
  STARS: (n) => (n / 100) * 1.99,
  CUP: (n) => n / 250,
};

// ============================================
// Utilidades puras (testeadas en src/lib/__tests__/qvapay-postlaunch.test.ts)
// ============================================

/** Ventana [inicio, fin) de un mes "YYYY-MM" en UTC. */
export function monthWindow(monthStr) {
  const m = /^(\d{4})-(\d{2})$/.exec(monthStr || '');
  if (!m) throw new Error(`Mes inválido: "${monthStr}" (formato esperado YYYY-MM)`);
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1; // Date usa 0-11
  if (monthIdx < 0 || monthIdx > 11) throw new Error(`Mes inválido: "${monthStr}"`);
  return {
    start: new Date(Date.UTC(year, monthIdx, 1)),
    end: new Date(Date.UTC(year, monthIdx + 1, 1)),
    label: monthStr,
  };
}

/** Mes ANTERIOR al actual (UTC) — el día 1 cierra el mes terminado. */
export function previousMonth(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Escapado RFC 4180 de un campo CSV (comillas dobles, coma, salto). */
export function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Fila CSV: array de valores → línea escapada. */
export function toCsvLine(values) {
  return values.map(csvEscape).join(',');
}

/**
 * Normaliza las filas crudas de las dos consultas (cobros online +
 * manuales) en las filas contables. Cada cobro online llega con su
 * canal implícito en el id (prefijo stars:) — aquí se fija la moneda,
 * el importe (histórico NULL → precio vigente de entonces, marcado en
 * detalle) y la equivalencia USD informativa. Salida ordenada por fecha.
 */
export function buildAccountingRows(onlineRows, manualRows) {
  const rows = [];
  for (const c of onlineRows) {
    const isStars = String(c.id_cobro).startsWith('stars:');
    const canal = isStars ? 'STARS' : 'QVAPAY';
    const moneda = c.moneda || (isStars ? 'STARS' : 'QUSD');
    // el precio vigente de ENTONCES (era pre-v4.23.0, importe NULL)
    const precioHist = isStars ? HISTORICO.STARS : HISTORICO.QUSD;
    const historico = c.importe === null || c.importe === undefined;
    const importe = historico ? precioHist : Number(c.importe);
    rows.push({
      fecha: c.fecha,
      canal,
      id_cobro: c.id_cobro,
      usuario: c.usuario,
      identidad: c.identidad,
      importe,
      moneda,
      usd: USD_EQUIV[moneda] ? USD_EQUIV[moneda](importe) : null,
      licencia_vence: c.licencia_vence,
      detalle: historico ? 'histórico: importe reconstruido con el precio vigente de entonces' : '',
    });
  }
  for (const m of manualRows) {
    // MANUAL: el importe real es el priceCup fijado al solicitar la
    // licencia; si la fila no lo trae (legada), tarifa vigente.
    const historico = m.priceCup === null || m.priceCup === undefined;
    const importe = historico ? HISTORICO.CUP : Number(m.priceCup);
    rows.push({
      fecha: m.fecha,
      canal: 'MANUAL',
      id_cobro: m.id_cobro,
      usuario: m.usuario,
      identidad: m.identidad,
      importe,
      moneda: 'CUP',
      usd: USD_EQUIV.CUP(importe),
      licencia_vence: m.licencia_vence,
      detalle: historico ? 'histórico: tarifa vigente de entonces (sin priceCup registrado)' : '',
    });
  }
  rows.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  return rows;
}

const CSV_HEADER = [
  'fecha',
  'canal',
  'id_cobro',
  'usuario',
  'identidad',
  'importe',
  'moneda',
  'usd_equivalente_aprox',
  'licencia_vence',
  'detalle',
];

/** CSV completo (cabecera + filas). */
export function buildAccountingCsv(rows) {
  return [
    toCsvLine(CSV_HEADER),
    ...rows.map((r) =>
      toCsvLine([
        r.fecha,
        r.canal,
        r.id_cobro,
        r.usuario,
        r.identidad,
        r.importe,
        r.moneda,
        r.usd !== null && r.usd !== undefined ? r.usd.toFixed(2) : '',
        r.licencia_vence,
        r.detalle,
      ])
    ),
  ].join('\n');
}

/** Resumen de conciliación por canal (conteo + importes por moneda). */
export function summarizeCharges(rows) {
  const by = {};
  for (const r of rows) {
    by[r.canal] ??= { canal: r.canal, cobros: 0, importe: 0, moneda: r.moneda, usd: 0, historicos: 0 };
    by[r.canal].cobros += 1;
    by[r.canal].importe += Number(r.importe) || 0;
    by[r.canal].usd += r.usd ?? 0;
    if (r.detalle) by[r.canal].historicos += 1;
  }
  return Object.values(by).sort((a, b) => a.canal.localeCompare(b.canal));
}

/** Formatea el resumen textual (Telegram + log) del modo accounting. */
export function formatAccountingSummary(label, summaryRows, csvBytes) {
  const lines = [`📊 Contabilidad PalomaGest — ${label}`, ''];
  let usdTotal = 0;
  for (const s of summaryRows) {
    usdTotal += s.usd;
    const hist = s.historicos ? ` (${s.historicos} histórico${s.historicos === 1 ? '' : 's'})` : '';
    lines.push(`• ${s.canal}: ${s.cobros} cobro${s.cobros === 1 ? '' : 's'} · ${s.importe} ${s.moneda}${hist}`);
  }
  lines.push('', `≈ ${usdTotal.toFixed(2)} USD en total (equivalencia informativa)`, `CSV: ${csvBytes} B`);
  return lines.join('\n');
}

/** Formatea el informe semanal (Telegram + log) del modo metrics. */
export function formatMetricsReport(d) {
  const pct = (a, b) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : '—');
  const L = [];
  L.push('📈 PalomaGest — resumen post-lanzamiento (F9)');
  L.push(`Generado: ${d.generado}`);
  L.push('');
  L.push('👥 Comunidad');
  L.push(`• Usuarios: ${d.usuarios.total} (+${d.usuarios.nuevos7d} en 7d, +${d.usuarios.nuevos30d} en 30d)`);
  L.push(`• Identidades: QvaPay ${d.usuarios.qvapay} · Telegram ${d.usuarios.telegram} · email ${d.usuarios.email}`);
  L.push('');
  L.push('🔌 Actividad (sesiones propias)');
  for (const p of d.sesiones) {
    L.push(`• ${p.plataforma}: ${p.activas} activas · ${p.dau} hoy · ${p.wau} en 7d`);
  }
  L.push('');
  L.push('💎 Negocio');
  L.push(
    `• Pro activos: ${d.licencias.usuariosPro} de ${d.usuarios.total} usuarios (conversión ${pct(
      d.licencias.usuariosPro,
      d.usuarios.total
    )})`
  );
  L.push(
    `• Licencias activas: ${d.licencias.activas} (QvaPay ${d.licencias.qvapay} · Stars ${d.licencias.stars} · manual ${d.licencias.manual} · regalo ${d.licencias.gift})`
  );
  L.push(`• Por vencer en 30d: ${d.licencias.porVencer30d} · solicitudes manuales pendientes: ${d.solicitudesPendientes}`);
  L.push('');
  L.push('💰 Cobros');
  L.push(`• QvaPay: ${d.cobros.qvapay7d} en 7d (total ${d.cobros.qvapayTotal}) · ${d.cobros.qvapayQusd} qUSD acumulados`);
  L.push(`• Stars: ${d.cobros.stars7d} en 7d (total ${d.cobros.starsTotal}) · ${d.cobros.starsImporte} ⭐ acumuladas`);
  L.push(`• Manuales activados en 30d: ${d.cobros.manuales30d} (tarifa ${PRECIOS.CUP} CUP)`);
  L.push('');
  L.push('🩺 Salud');
  L.push(`• BD (SELECT 1): ${d.salud.dbOk ? 'OK' : 'FALLO'} · ${d.salud.dbLatenciaMs} ms`);
  L.push(
    `• /api/health: ${d.salud.appOk ? `OK · ${d.salud.appLatenciaMs} ms` : d.salud.appError || 'sin URL (APP_URL)'}`
  );
  return L.join('\n');
}

// ============================================
// Acceso a BD — sesión READ ONLY por construcción
// ============================================

function databaseUrl() {
  const url = process.env.DATABASE_URL || process.env.NEON_DATABASE_URL || '';
  if (!url) {
    console.error('Falta DATABASE_URL (o NEON_DATABASE_URL en CI). Solo lectura; nunca escribe.');
    process.exit(1);
  }
  // Neon exige TLS: si la URL no trae sslmode, exigirlo aquí (pg
  // resuelve sslmode=require sin verificación de CA, igual que la app)
  return /sslmode=/.test(url) ? url : url + (url.includes('?') ? '&' : '?') + 'sslmode=require';
}

async function connectReadOnly() {
  // Import perezoso: los tests importan las funciones puras de este
  // módulo SIN cargar el driver de Postgres (jsdom no lo necesita).
  const { Client } = await import('pg');
  const client = new Client({ connectionString: databaseUrl() });
  await client.connect();
  // La sesión queda de SOLO LECTURA para TODO lo que corra después:
  // un SELECT editado a futuro con UPDATE/DELETE fallará aquí mismo.
  await client.query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY');
  return client;
}

// ============================================
// Modo metrics — una tanda de SELECTs agregados
// ============================================

async function runMetrics(client) {
  const t0 = Date.now();
  const r = await Promise.all([
    client.query(`
      SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE "createdAt" >= NOW() - INTERVAL '7 days')::int AS nuevos7d,
             COUNT(*) FILTER (WHERE "createdAt" >= NOW() - INTERVAL '30 days')::int AS nuevos30d,
             COUNT(*) FILTER (WHERE "qvaPayUuid" IS NOT NULL)::int AS qvapay,
             COUNT(*) FILTER (WHERE "telegramId" IS NOT NULL)::int AS telegram
      FROM users`),
    client.query(`
      SELECT COUNT(*)::int AS email FROM email_accounts WHERE verified = TRUE`),
    client.query(`
      SELECT platform AS plataforma,
             COUNT(*) FILTER (
               WHERE "revokedAt" IS NULL AND "retiredAt" IS NULL
                 AND "expiresAt" > NOW() AND "absoluteExpiresAt" > NOW()
             )::int AS activas,
             COUNT(DISTINCT "userId") FILTER (WHERE "lastUsedAt" > NOW() - INTERVAL '1 day')::int AS dau,
             COUNT(DISTINCT "userId") FILTER (WHERE "lastUsedAt" > NOW() - INTERVAL '7 day')::int AS wau
      FROM sessions GROUP BY platform ORDER BY platform`),
    client.query(`
      SELECT
        COUNT(*) FILTER (WHERE "isActive" AND "expiresAt" > NOW())::int AS activas,
        COUNT(*) FILTER (WHERE "isActive" AND "expiresAt" > NOW() AND "expiresAt" < NOW() + INTERVAL '30 days')::int AS "porVencer30d",
        COUNT(*) FILTER (WHERE type = 'QVAPAY' AND "isActive" AND "expiresAt" > NOW())::int AS qvapay,
        COUNT(*) FILTER (WHERE type = 'STARS' AND "isActive" AND "expiresAt" > NOW())::int AS stars,
        COUNT(*) FILTER (WHERE type = 'MANUAL' AND "isActive" AND "expiresAt" > NOW())::int AS manual,
        COUNT(*) FILTER (WHERE type = 'GIFT' AND "isActive" AND "expiresAt" > NOW())::int AS gift,
        COUNT(DISTINCT "userId") FILTER (WHERE "isActive" AND "expiresAt" > NOW())::int AS "usuariosPro"
      FROM licenses`),
    client.query(`
      SELECT
        COUNT(*) FILTER (WHERE "transactionUuid" NOT LIKE 'stars:%' AND "createdAt" >= NOW() - INTERVAL '7 days')::int AS qvapay7d,
        COUNT(*) FILTER (WHERE "transactionUuid" NOT LIKE 'stars:%')::int AS "qvapayTotal",
        COUNT(*) FILTER (WHERE "transactionUuid" LIKE 'stars:%' AND "createdAt" >= NOW() - INTERVAL '7 days')::int AS stars7d,
        COUNT(*) FILTER (WHERE "transactionUuid" LIKE 'stars:%')::int AS "starsTotal",
        -- COALESCE interno: los cobros previos a v4.23.0 tienen importe NULL
        -- (histórico) — se reconstruyen con el precio vigente de ENTONCES
        -- (era 4 qUSD/200⭐ hasta 2026-12-02; mismo criterio documentado
        -- del CSV contable). Sin esto el resumen diría "total 1 · 0 qUSD",
        -- que confunde más que informa.
        COALESCE(SUM(COALESCE("importe", ${HISTORICO.QUSD})) FILTER (WHERE "transactionUuid" NOT LIKE 'stars:%'), 0)::float AS "qvapayQusd",
        COALESCE(SUM(COALESCE("importe", ${HISTORICO.STARS})) FILTER (WHERE "transactionUuid" LIKE 'stars:%'), 0)::float AS "starsImporte"
      FROM qvapay_charges`),
    client.query(`
      SELECT COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pendientes
      FROM license_requests`),
    client.query(`
      SELECT COUNT(*)::int AS manuales30d FROM licenses
      WHERE type = 'MANUAL' AND "activatedAt" >= NOW() - INTERVAL '30 days'`),
  ]);
  const [usuarios, emails, sesiones, licencias, cobros, solicitudes, manuales] = r;
  const dbLatenciaMs = Date.now() - t0;

  // Salud de la app (endpoint público, sin credenciales): /api/health
  const appUrl = (process.env.APP_URL || 'https://gestiondepalomares.cu').replace(/\/$/, '');
  const h0 = Date.now();
  let saludApp = { appOk: false, appLatenciaMs: null, appError: null };
  try {
    const res = await fetch(`${appUrl}/api/health`, { signal: AbortSignal.timeout(10_000) });
    saludApp = {
      appOk: res.ok,
      appLatenciaMs: res.ok ? Date.now() - h0 : null,
      appError: res.ok ? null : `HTTP ${res.status}`,
    };
  } catch (e) {
    saludApp.appError = e.name === 'TimeoutError' ? 'timeout 10 s' : String(e.message || e);
  }

  return {
    generado: new Date().toISOString(),
    usuarios: { ...usuarios.rows[0], email: emails.rows[0].email },
    sesiones: sesiones.rows,
    licencias: licencias.rows[0],
    cobros: { ...cobros.rows[0], manuales30d: manuales.rows[0].manuales30d },
    solicitudesPendientes: solicitudes.rows[0].pendientes,
    salud: { dbOk: true, dbLatenciaMs, ...saludApp },
  };
}

// ============================================
// Modo accounting — cobros del mes (todas las vías)
// ============================================

async function runAccounting(client, monthStr) {
  const { start, end, label } = monthWindow(monthStr);
  // Cobros online del mes: cargo + usuario + licencia vigente tras el
  // cobro (LATERAL: notes se sobreescribe con pagos posteriores, no es
  // rastreable; la vencida más lejana emitida por el cobro sí)
  const online = await client.query(
    `
    SELECT c."createdAt" AS fecha,
           c."transactionUuid" AS id_cobro,
           u."username" AS usuario,
           COALESCE('@' || u."qvaPayUsername", 'tg:' || u."telegramId", u."username") AS identidad,
           c."importe" AS importe,
           c."moneda" AS moneda,
           l."expiresAt" AS licencia_vence
    FROM qvapay_charges c
    JOIN users u ON u."id" = c."userId"
    LEFT JOIN LATERAL (
      SELECT "expiresAt" FROM licenses
      WHERE "userId" = c."userId" AND "expiresAt" > c."createdAt"
      ORDER BY "expiresAt" DESC LIMIT 1
    ) l ON TRUE
    WHERE c."createdAt" >= $1 AND c."createdAt" < $2
    ORDER BY c."createdAt"`,
    [start, end]
  );
  // Manuales del mes: licencias MANUAL activadas + priceCup de la
  // solicitud aprobada más cercana (el importe real pactado)
  const manual = await client.query(
    `
    SELECT l."activatedAt" AS fecha,
           l."id" AS id_cobro,
           u."username" AS usuario,
           COALESCE('@' || u."qvaPayUsername", 'tg:' || u."telegramId", u."username") AS identidad,
           lr."priceCup" AS "priceCup",
           l."expiresAt" AS licencia_vence
    FROM licenses l
    JOIN users u ON u."id" = l."userId"
    LEFT JOIN LATERAL (
      SELECT "priceCup" FROM license_requests
      WHERE "userId" = l."userId" AND status = 'APPROVED'
        AND "updatedAt" BETWEEN l."activatedAt" - INTERVAL '30 days' AND l."activatedAt" + INTERVAL '1 day'
      ORDER BY "updatedAt" DESC LIMIT 1
    ) lr ON TRUE
    WHERE l."type" = 'MANUAL' AND l."activatedAt" >= $1 AND l."activatedAt" < $2
    ORDER BY l."activatedAt"`,
    [start, end]
  );
  return { label, online: online.rows, manual: manual.rows };
}

// ============================================
// Telegram (texto plano — sin parse_mode: nada que escapar)
// ============================================

async function notifyTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.ADMIN_TELEGRAM_ID;
  if (!token || !chatId) {
    console.error('WARN: TELEGRAM_BOT_TOKEN/ADMIN_TELEGRAM_ID no configurados — sin notificación por chat');
    return false;
  }
  // Límite de Telegram: 4096 chars por mensaje — recortar por seguridad
  const body = text.length > 4000 ? text.slice(0, 3997) + '\n…' : text;
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: body }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    console.error(`WARN: Telegram respondió ${res.status}`);
    return false;
  }
  console.log('Notificación de Telegram enviada al admin ✓');
  return true;
}

// ============================================
// main
// ============================================

async function main() {
  const args = process.argv.slice(2);
  const modo = args[0] || '';
  const notify = args.includes('--notify');
  const monthIdx = args.indexOf('--month');
  const monthArg = monthIdx >= 0 ? args[monthIdx + 1] : null;
  const outIdx = args.indexOf('--out');
  const outArg = outIdx >= 0 ? args[outIdx + 1] : null;

  if (modo !== 'metrics' && modo !== 'accounting') {
    console.error(
      'Uso:\n' +
        '  node scripts/qvapay-postlaunch.mjs metrics [--notify]\n' +
        '  node scripts/qvapay-postlaunch.mjs accounting [--month 2026-11] [--out archivo.csv] [--notify]'
    );
    process.exit(1);
  }

  const client = await connectReadOnly();
  try {
    if (modo === 'metrics') {
      const data = await runMetrics(client);
      const report = formatMetricsReport(data);
      console.log(report);
      if (notify) await notifyTelegram(report);
    } else {
      const monthStr = monthArg || previousMonth();
      const { label, online, manual } = await runAccounting(client, monthStr);
      const rows = buildAccountingRows(online, manual);
      const csv = buildAccountingCsv(rows);
      console.log(csv);
      if (outArg) {
        writeFileSync(outArg, csv + '\n', 'utf8');
        console.error(`CSV guardado en ${outArg} (${csv.length} B, ${rows.length} cobros)`);
      }
      const summary = formatAccountingSummary(label, summarizeCharges(rows), Buffer.byteLength(csv, 'utf8'));
      console.error(summary);
      if (notify) await notifyTelegram(summary);
    }
  } finally {
    await client.end();
  }
}

// Solo ejecutar como script directo (los tests importan las puras)
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error('ERROR:', e.message);
    process.exit(1);
  });
}
