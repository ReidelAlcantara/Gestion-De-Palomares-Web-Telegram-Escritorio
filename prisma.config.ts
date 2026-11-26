// ============================================
// PRISMA CONFIG - PalomaGest (Prisma 7)
// ============================================
// Prisma 7 ya no lee .env automáticamente ni acepta `url` en el
// schema: la conexión para migraciones/db push se declara aquí.
//  - Vercel/CI: DATABASE_URL es una variable de entorno real
//  - Local:     .env la carga dotenv (no-op si no existe el fichero)
// El cliente (src/lib/db.ts) NO usa esta URL: se conecta con el
// driver adapter (@prisma/adapter-pg) pasado a PrismaClient.
//
// v4.4.0 (26/11/2026, incidente de los 3 builds en ERROR): las
// MIGRACIONES usan DATABASE_URL_MIGRATIONS (endpoint DIRECTO de
// Neon, sin -pooler) cuando existe. El advisory lock de sesión de
// prisma migrate (pg_advisory_lock(72707369)) NO es seguro a través
// del pooler de Neon en modo transacción: el lock queda pegado a una
// conexión de servidor del pool y el "unlock" puede caer en otra —
// el lock varado bloquea TODOS los migrates posteriores con P1002
// (diagnóstico real: sesión idle de pgbouncer reteniéndolo durante
// horas). Con la conexión directa, acquire+unlock van por la misma
// sesión y el lock se libera de verdad.
// El runtime (app serverless) SIGUE en el pooler (DATABASE_URL), que
// es lo correcto para serverless.
// ============================================
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // migraciones: conexión directa si está definida; si no, la misma
    // de la app (compatibilidad con entornos que solo tienen pooler)
    url: process.env.DATABASE_URL_MIGRATIONS || process.env.DATABASE_URL,
  },
});
