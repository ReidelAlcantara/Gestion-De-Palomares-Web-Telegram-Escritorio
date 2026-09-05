// ============================================
// Cliente de base de datos Prisma - PalomaGest
// ============================================
// Configurado para PostgreSQL (Neon) con adaptador oficial.
// Usa PrismaPg adapter para conexiones serverless.
// ============================================

import { PrismaClient } from '@/generated/prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'

// ============================================
// Configuración del pool de conexiones
// Usa DATABASE_URL (con PgBouncer de Neon para serverless)
// ============================================
const connectionString = process.env.DATABASE_URL

// Crear pool de conexiones PostgreSQL
const pool = new Pool({
  connectionString,
  // Configuración para serverless (Vercel)
  max: 10, // Máximo de conexiones en el pool
  idleTimeoutMillis: 30000, // Cerrar conexiones inactivas después de 30s
  connectionTimeoutMillis: 5000, // Timeout de conexión 5s
})

// Crear adaptador Prisma para PostgreSQL
const adapter = new PrismaPg(pool)

// Extensiones de TypeScript: permitir almacenar la instancia
// de PrismaClient en globalThis para reutilización en desarrollo
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

// Crear o reutilizar la instancia de PrismaClient con adaptador.
// En desarrollo (NODE_ENV !== 'production'), se almacena en
// globalThis para sobrevivir al hot-reload de Next.js.
export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter,
    // Registrar consultas SQL en consola solo en desarrollo
    log: process.env.NODE_ENV === 'development' ? ['query'] : [],
  })

// Guardar la instancia en globalThis para reutilización en desarrollo
if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = db
}
