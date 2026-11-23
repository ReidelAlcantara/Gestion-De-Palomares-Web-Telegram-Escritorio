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
  // v4.3.3 (P2-22 del informe): max 10→5. En serverless cada instancia
  // de la función abre SU PROPIO pool: N instancias concurrentes × 10
  // conexiones agotan el límite de Neon (plan gratuito). Con 5 el
  // techo por instancia se reduce a la mitad sin afectar el throughput
  // real de esta app (consultas cortas, concurrencia baja por instancia).
  max: 5,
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
