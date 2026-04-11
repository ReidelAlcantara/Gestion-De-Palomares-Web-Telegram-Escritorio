import { defineConfig } from '@prisma/config';

export default defineConfig({
  earlyAccess: true,
  schema: './schema.prisma',
  // Configuración de conexión para desarrollo y producción
  migrate: {
    // Usar DATABASE_URL para migraciones (debe ser conexión directa, no pooled)
    adapter: async () => {
      const { PrismaPg } = await import('@prisma/adapter-pg');
      const { Pool } = await import('pg');
      
      const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
      const pool = new Pool({ connectionString });
      
      return new PrismaPg(pool);
    },
  },
});
