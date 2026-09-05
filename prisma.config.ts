// ============================================
// PRISMA CONFIG - PalomaGest (Prisma 7)
// ============================================
// Prisma 7 ya no lee .env automáticamente ni acepta `url` en el
// schema: la conexión para migraciones/db push se declara aquí.
//  - Vercel/CI: DATABASE_URL es una variable de entorno real
//  - Local:     .env la carga dotenv (no-op si no existe el fichero)
// El cliente (src/lib/db.ts) NO usa esta URL: se conecta con el
// driver adapter (@prisma/adapter-pg) pasado a PrismaClient.
// ============================================
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
